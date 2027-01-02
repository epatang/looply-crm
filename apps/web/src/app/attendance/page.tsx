'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Check,
  Clock3,
  Download,
  FileClock,

  Image as ImageIcon,
  LogIn,
  LogOut,
  Search,
  Settings2,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import api from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/user-avatar';
import { errorMessage, useToast } from '@/components/ui/toast';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { cn } from '@/lib/utils';
import { OnShiftSlider, FacePile, type OnShiftRow } from './on-shift';
import { ProtectedThumb } from './photo-thumb';
import TeamLeaveSummary from './team-summary';
import LeavePersonaView from './leave-persona';
import WeeklyTimeline from './weekly-timeline';

const AttendanceCamera = dynamic(() => import('../attendance-camera'), { ssr: false });
const AttendanceManagePanel = dynamic(() => import('./attendance-manage-panel'), { ssr: false });

type AttendanceSession = {
  id: string;
  checkIn: string;
  checkOut: string | null;
  checkInPhotoUrl: string | null;
  checkOutPhotoUrl: string | null;
  source: string;
  verificationMethod?: string | null;
};

type AttendanceRecord = {
  id: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number | null;
  status: string;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  halfDay: boolean;
  notes: string | null;
  user?: { id: string; firstName: string; lastName: string; department?: { name: string } | null };
  sessions: AttendanceSession[];
};

type AttendancePolicy = {
  officeStartTime: string;
  officeEndTime: string;
  halfDayCutoffTime: string;
  gracePeriodMinutes: number;
  breakDeductionMinutes: number;
  fullDayMinimumMinutes: number;
  halfDayMinimumMinutes: number;
  halfDaysPerDeduction: number;
  weeklyOffDays: string[];
  firstSaturdayOff: boolean;
  belowHalfDayStatus: string;
  overtimeMode: string;
  trackEarlyDeparture: boolean;
  timeZone: string;
};

type AttendanceEmployee = {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  department?: { name: string } | null;
};

type AttendanceReportRow = {
  user: AttendanceEmployee;
  totalWorkingDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  leaveDays?: number;
  lateDays: number;
  onTimeDays: number;
  workingMinutes: number;
  completedMinutes: number;
  expectedMinutes: number;
  attendancePercentage: number;
  halfDayDeductionEquivalent: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  completedWorkingDays: number;
  averageDailyMinutes: number;
};

type AttendanceDashboard = {
  date: string;
  totalEmployees: number;
  presentToday: number;
  absentToday: number;
  lateArrivals: number;
  onTimeEmployees: number;
  halfDays: number;
  onLeaveToday?: number;
  currentlyWorking: number;
  notPunchedIn: number;
  averageWorkingHours: number;
  averageWorkingMinutes?: number;
  monthly: AttendanceReportRow[];
  currentlyWorkingEmployees: { user: AttendanceEmployee; checkIn: string | null }[];
  lateEmployees: AttendanceEmployee[];
  absentEmployees: AttendanceEmployee[];
};

type AttendanceCorrection = {
  id: string;
  date: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  reason: string;
  status: string;
  reviewNotes: string | null;
  user?: AttendanceEmployee;
  requestedBy?: AttendanceEmployee;
};

type AttendanceHoliday = { id: string; name: string; date: string };

type ManageTodayUser = {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  avatar?: string | null;
  department?: { id: string; name: string } | null;
};

type ManageTodayRow = {
  user: ManageTodayUser;
  date: string;
  status: string;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  workingMinutes: number;
  isOngoing: boolean;
  sessionsCount: number;
  sessions: {
    id: string;
    checkIn: string;
    checkOut: string | null;
    checkInPhotoUrl: string | null;
    checkOutPhotoUrl: string | null;
    source: string;
  }[];
};

type ManageToday = {
  date: string;
  timeZone: string;
  workingDay: boolean;
  summary: Record<string, number>;
  rows: ManageTodayRow[];
};

const STATUS_LABELS: Record<string, string> = {
  absent: 'Absent',
  on_time: 'On time',
  slightly_late: 'Slightly late',
  late: 'Late',
  half_day: 'Half day',
  present: 'Present',
  working: 'Working',
  checked_out: 'Checked out',
  on_leave: 'On leave',
  pending: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
};

const STATUS_STYLES: Record<string, string> = {
  absent: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-100',
  late: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-100',
  slightly_late: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-100',
  half_day: 'bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-400 ring-orange-100',
  on_time: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-100',
  present: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-100',
  working: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-200',
  checked_out: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-400 ring-sky-100',
  on_leave: 'bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 ring-violet-100',
  pending: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-100',
  approved: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-100',
  rejected: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-100',
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const IST_TIME_ZONE = 'Asia/Kolkata';

function currentMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

function todayKeyInZone(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Short timezone badge — "IST" for Asia/Kolkata, otherwise the IANA name. */
function tzBadge(timeZone: string) {
  return timeZone === IST_TIME_ZONE ? 'IST' : timeZone;
}

/** "10:30" → "10:30 AM" (shift times are already stored as org-local HH:mm). */
function formatShiftTime(hhmm?: string | null) {
  if (!hhmm) return '—';
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function formatTime(value: string | null | undefined, timeZone: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(new Date(value));
}

function formatDate(value: string | Date | null | undefined, timeZone: string) {
  if (!value) return '—';
  const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: isDateOnly ? 'UTC' : timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(isDateOnly ? `${value}T00:00:00.000Z` : value));
}

function timeInputInZone(value: string | null, timeZone: string) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.hour}:${fields.minute}`;
}

function formatDuration(minutes: number) {
  const safeMinutes = Math.max(0, Math.floor(minutes || 0));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  return `${hours}h ${String(remainder).padStart(2, '0')}m`;
}

function formatHms(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatClockDuration(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${STATUS_STYLES[status] ?? 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 ring-gray-200'}`}>
      {status === 'working' && (
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
      )}
      {STATUS_LABELS[status] ?? status.replaceAll('_', ' ')}
    </span>
  );
}

function ProtectedPhotoDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const photoQuery = useQuery({
    queryKey: ['attendance-photo', url],
    queryFn: () => api.get(url, { responseType: 'blob' }).then((response) => response.data as Blob),
    staleTime: 5 * 60 * 1000,
  });
  const objectUrl = useMemo(
    () => photoQuery.data ? URL.createObjectURL(photoQuery.data) : '',
    [photoQuery.data],
  );
  useEffect(() => {
    if (objectUrl) return () => URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Attendance photo">
      <div className="w-[95vw] sm:w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111113] shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900 dark:text-zinc-100">Attendance verification photo</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Close photo" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
        <div className="flex min-h-48 items-center justify-center bg-gray-50 dark:bg-[#1B1B1D] p-4">
          {photoQuery.isPending && <p className="text-sm text-gray-500 dark:text-zinc-400">Loading secure photo…</p>}
          {photoQuery.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Could not load this attendance photo.</p>}
          {objectUrl && <Image src={objectUrl} alt="Attendance verification" width={1600} height={1200} unoptimized className="max-h-[70vh] max-w-full rounded-lg object-contain" />}
        </div>
      </div>
    </div>
  );
}

function PhotoButton({ url, label, onSelect }: { url: string | null; label: string; onSelect: (url: string) => void }) {
  if (!url) return <span className="text-xs text-gray-300">—</span>;
  return (
    <button type="button" onClick={() => onSelect(url)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:bg-brand-500/10">
      <ImageIcon className="h-3.5 w-3.5" />{label}
    </button>
  );
}

export default function AttendancePage() {
  const { role, user, hasRole } = useAuth();
  const isHr = role === 'admin' || role === 'hr';
  const isManager = role === 'manager';
  const canViewTeam = isHr || isManager;
  // Team-wide leave balances are restricted to Admin / Super Admin only.
  const isAdminOnly = hasRole('Admin', 'Super Admin');
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState(canViewTeam ? 'dashboard' : 'overview');
  const [month, setMonth] = useState(currentMonth);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [cameraAction, setCameraAction] = useState<'check-in' | 'check-out' | null>(null);
  const [punchSuccess, setPunchSuccess] = useState<{ photo: string | null; checkIn: string | null } | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState('');
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [correctionDate, setCorrectionDate] = useState('');
  const [correctionCheckIn, setCorrectionCheckIn] = useState('');
  const [correctionCheckOut, setCorrectionCheckOut] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [settingsForm, setSettingsForm] = useState<AttendancePolicy | null>(null);
  const [holidayName, setHolidayName] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [clock, setClock] = useState(() => new Date());
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const todayQuery = useQuery({
    queryKey: ['attendance-today'],
    queryFn: () => api.get('/attendance/today').then((response) => response.data),
  });
  const dashboardQuery = useQuery<AttendanceDashboard>({
    queryKey: ['attendance-dashboard', month],
    queryFn: () => api.get('/attendance/dashboard', { params: { month } }).then((response) => response.data as AttendanceDashboard),
    enabled: isHr && tab === 'dashboard',
    refetchInterval: 60_000,
  });
  // Today's per-employee manage rows power the face piles, on-shift slider and
  // overview table. Shares the ['attendance-manage', ''] cache key with the panel.
  const manageTodayQuery = useQuery<ManageToday>({
    queryKey: ['attendance-manage', ''],
    queryFn: () => api.get('/attendance/manage', { params: {} }).then((response) => response.data as ManageToday),
    enabled: canViewTeam && (tab === 'dashboard' || tab === 'overview'),
    refetchInterval: 60_000,
  });
  const reportQuery = useQuery<AttendanceReportRow[]>({
    queryKey: ['attendance-report', month],
    queryFn: () => api.get('/attendance/report', { params: { month } }).then((response) => response.data as AttendanceReportRow[]),
    enabled: isHr && tab === 'reports',
  });
  const historyQuery = useQuery({
    queryKey: ['attendance', month, debouncedSearch, statusFilter],
    queryFn: () => api.get('/attendance', {
      params: {
        month,
        ...(isHr ? {} : { mine: 'true' }),
        ...(isHr && debouncedSearch ? { search: debouncedSearch } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      },
    }).then((response) => response.data as AttendanceRecord[]),
    enabled: tab === 'records' || tab === 'history',
  });
  const settingsQuery = useQuery({
    queryKey: ['attendance-settings'],
    queryFn: () => api.get('/attendance/settings').then((response) => response.data as AttendancePolicy),
    enabled: isHr && tab === 'settings',
  });
  const correctionsQuery = useQuery<AttendanceCorrection[]>({
    queryKey: ['attendance-corrections', isHr, isHr ? 'pending' : 'mine'],
    queryFn: () => api.get(isHr ? '/attendance/corrections' : '/attendance/corrections/mine', {
      params: isHr ? { status: 'pending' } : undefined,
    }).then((response) => response.data as AttendanceCorrection[]),
    enabled: tab === 'corrections',
  });
  const holidaysQuery = useQuery<AttendanceHoliday[]>({
    queryKey: ['attendance-holidays'],
    queryFn: () => api.get('/leave/holidays').then((response) => response.data as AttendanceHoliday[]),
    enabled: isHr && tab === 'settings',
  });
  const today = todayQuery.data;
  const activeSettings = settingsForm ?? settingsQuery.data ?? null;
  const correctionDateValue = correctionDate || today?.date || todayKeyInZone(today?.timeZone || activeSettings?.timeZone || IST_TIME_ZONE);

  const invalidateAttendance = () => {
    void queryClient.invalidateQueries({ queryKey: ['attendance-today'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-corrections'] });
    void queryClient.invalidateQueries({ queryKey: ['attendance-manage'] });
  };

  const updateSettings = useMutation({
    mutationFn: (settings: AttendancePolicy) => api.put('/attendance/settings', settings).then((response) => response.data),
    onSuccess: (settings) => {
      queryClient.setQueryData(['attendance-settings'], settings);
      void queryClient.invalidateQueries({ queryKey: ['attendance-today'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-report'] });
      toast.success('Attendance policy saved');
    },
    onError: (error) => toast.error('Could not save attendance settings', errorMessage(error)),
  });
  const saveShift = useMutation({
    mutationFn: (settings: AttendancePolicy) => api.put('/attendance/settings', settings).then((response) => response.data),
    onSuccess: (settings) => {
      queryClient.setQueryData(['attendance-settings'], settings);
      setSettingsForm(null);
      void queryClient.invalidateQueries({ queryKey: ['attendance-today'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-dashboard'] });
      toast.success('Office shift updated successfully');
    },
    onError: (error) => toast.error('Could not save shift settings', errorMessage(error)),
  });
  const submitCorrection = useMutation({
    mutationFn: () => api.post('/attendance/corrections', {
      date: correctionDateValue,
      ...(correctionCheckIn ? { requestedCheckInTime: correctionCheckIn } : {}),
      ...(correctionCheckOut ? { requestedCheckOutTime: correctionCheckOut } : {}),
      reason: correctionReason,
    }),
    onSuccess: () => {
      setCorrectionCheckIn('');
      setCorrectionCheckOut('');
      setCorrectionReason('');
      void queryClient.invalidateQueries({ queryKey: ['attendance-corrections'] });
      toast.success('Correction request submitted', 'An attendance administrator will review your request.');
    },
    onError: (error) => toast.error('Could not submit correction', errorMessage(error)),
  });
  const decideCorrection = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) =>
      api.patch(`/attendance/corrections/${id}`, { status }).then((response) => response.data),
    onSuccess: () => {
      invalidateAttendance();
      toast.success('Correction reviewed');
    },
    onError: (error) => toast.error('Could not review correction', errorMessage(error)),
  });
  const editAttendance = useMutation({
    mutationFn: ({ id, values }: { id: string; values: Record<string, string> }) =>
      api.patch(`/attendance/${id}`, values).then((response) => response.data),
    onSuccess: () => {
      setEditingRecord(null);
      invalidateAttendance();
      toast.success('Attendance record updated', 'The change was added to the audit log.');
    },
    onError: (error) => toast.error('Could not update attendance record', errorMessage(error)),
  });
  const addHoliday = useMutation({
    mutationFn: () => api.post('/leave/holidays', { name: holidayName.trim(), date: holidayDate }),
    onSuccess: () => {
      setHolidayName('');
      setHolidayDate('');
      void queryClient.invalidateQueries({ queryKey: ['attendance-holidays'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-report'] });
      toast.success('Holiday added');
    },
    onError: (error) => toast.error('Could not add holiday', errorMessage(error)),
  });
  const removeHoliday = useMutation({
    mutationFn: (id: string) => api.delete(`/leave/holidays/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['attendance-holidays'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-report'] });
      toast.success('Holiday removed');
    },
    onError: (error) => toast.error('Could not remove holiday', errorMessage(error)),
  });

  const timeZone = today?.timeZone || activeSettings?.timeZone || IST_TIME_ZONE;
  const todayMetrics = today?.metrics;
  const istTime = new Intl.DateTimeFormat('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(clock);
  const shiftLabel = today?.settings
    ? `Office Shift ${formatShiftTime(today.settings.officeStartTime)} – ${formatShiftTime(today.settings.officeEndTime)}`
    : 'Office Shift';
  const displayRole = role === 'hr' ? 'HR' : role.charAt(0).toUpperCase() + role.slice(1);

  // Live working duration: completed session seconds + real-time elapsed on the open
  // session, computed from the stored UTC punch-in instant so refreshes never drift.
  const todaySessions: AttendanceSession[] = today?.sessions ?? [];
  const activeSession = todaySessions.find((session) => !session.checkOut) ?? null;
  const completedSeconds = todaySessions.reduce((sum, session) => sum + (session.checkOut
    ? Math.max(0, Math.floor((new Date(session.checkOut).getTime() - new Date(session.checkIn).getTime()) / 1000))
    : 0), 0);
  const liveSeconds = activeSession
    ? completedSeconds + Math.max(0, Math.floor((nowMs - new Date(activeSession.checkIn).getTime()) / 1000))
    : Math.max(0, completedSeconds - (todaySessions.length ? (today?.settings?.breakDeductionMinutes ?? 0) * 60 : 0));
  const liveStatus: string = activeSession
    ? 'working'
    : todaySessions.length
      ? 'checked_out'
      : (todayMetrics?.status ?? 'absent');
  // 11:00 AM IST cutoff: a late punch-in shows the Half Day pill even mid-shift.
  const badgeStatus: string = today?.metrics?.checkInAfterCutoff ? 'half_day' : liveStatus;
  const activeCheckIn = activeSession?.checkIn ?? null;

  // Tick every second only while a session is open; punching out clears the
  // interval so the display freezes at the exact persisted total.
  useEffect(() => {
    if (!activeCheckIn) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeCheckIn]);
  const monthly = today?.monthly;
  const history = historyQuery.data ?? [];
  const dashboard = dashboardQuery.data;

  // Team presence derived from today's manage rows (avatars + punch state).
  const manageRows = useMemo(() => manageTodayQuery.data?.rows ?? [], [manageTodayQuery.data]);
  const onShiftRows = useMemo<OnShiftRow[]>(
    () => manageRows.filter((r) => r.isOngoing),
    [manageRows],
  );
  const presenceMetrics = useMemo(() => {
    const working = manageRows.filter((r) => r.isOngoing);
    const punched = manageRows.filter((r) => !!r.firstCheckIn);
    const late = manageRows.filter((r) => r.status === 'late' || r.status === 'half_day');
    const notIn = manageRows.filter((r) => !r.firstCheckIn && !['off', 'on_leave'].includes(r.status));
    return [
      { key: 'working', label: 'Currently Working', count: dashboard?.currentlyWorking ?? working.length, users: working.map((r) => r.user), valueCls: 'text-emerald-600 dark:text-emerald-400', muted: false },
      { key: 'present', label: 'Present Today', count: dashboard?.presentToday ?? punched.length, users: punched.map((r) => r.user), valueCls: 'text-sky-600 dark:text-sky-400', muted: false },
      { key: 'late', label: 'Late Arrivals', count: dashboard?.lateArrivals ?? late.length, users: late.map((r) => r.user), valueCls: 'text-amber-600 dark:text-amber-400', muted: false },
      { key: 'out', label: 'Not Punched In', count: dashboard?.notPunchedIn ?? notIn.length, users: notIn.map((r) => r.user), valueCls: 'text-rose-600 dark:text-rose-400', muted: true },
    ];
  }, [manageRows, dashboard]);
  // Workforce insight cards — org-wide for HR (dashboard API), scoped for managers.
  const insightCards = useMemo(() => {
    if (isHr && dashboard) {
      const total = dashboard.totalEmployees || 0;
      const pct = total ? Math.round((dashboard.presentToday / total) * 100) : 0;
      return [
        { label: "Today's Presence", value: `${dashboard.presentToday} / ${dashboard.totalEmployees}`, sub: `${pct}% Present`, badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', icon: Users, iconCls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' },
        { label: 'On Time', value: `${dashboard.onTimeEmployees} Employees`, sub: 'On-time arrivals today', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', icon: Check, iconCls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' },
        { label: 'Late Arrivals', value: `${dashboard.lateArrivals} Employees`, sub: `After the ${formatShiftTime(activeSettings?.halfDayCutoffTime ?? '11:00')} cutoff`, badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300', icon: Clock3, iconCls: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400' },
        { label: 'On Leave', value: `${dashboard.onLeaveToday ?? 0} Approved`, sub: 'Approved leave today', badge: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300', icon: CalendarDays, iconCls: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400' },
      ];
    }
    if (canViewTeam) {
      const rows = manageRows;
      const present = rows.filter((r) => r.firstCheckIn).length;
      const late = rows.filter((r) => r.status === 'late' || r.status === 'half_day').length;
      const onLeave = rows.filter((r) => r.status === 'on_leave').length;
      const pct = rows.length ? Math.round((present / rows.length) * 100) : 0;
      return [
        { label: "Today's Presence", value: `${present} / ${rows.length}`, sub: `${pct}% Present`, badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', icon: Users, iconCls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' },
        { label: 'On Time', value: `${Math.max(0, present - late)} Employees`, sub: 'On-time arrivals today', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', icon: Check, iconCls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' },
        { label: 'Late Arrivals', value: `${late} Employees`, sub: 'Late / half-day today', badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300', icon: Clock3, iconCls: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400' },
        { label: 'On Leave', value: `${onLeave} Today`, sub: 'On approved leave', badge: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300', icon: CalendarDays, iconCls: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400' },
      ];
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHr, dashboard, canViewTeam, manageRows]);

  // Workforce metrics strip inside the weekly timeline card (same sources as insight cards).
  const workforceMetrics = useMemo(() => {
    if (isHr && dashboard) {
      const total = dashboard.totalEmployees || 0;
      return {
        present: dashboard.presentToday,
        total,
        pct: total ? Math.round((dashboard.presentToday / total) * 100) : 0,
        onTime: dashboard.onTimeEmployees,
        late: dashboard.lateArrivals,
        onLeave: dashboard.onLeaveToday ?? 0,
      };
    }
    if (canViewTeam) {
      const rows = manageRows;
      const present = rows.filter((r) => r.firstCheckIn).length;
      const late = rows.filter((r) => r.status === 'late' || r.status === 'half_day').length;
      const onLeave = rows.filter((r) => r.status === 'on_leave').length;
      return {
        present,
        total: rows.length,
        pct: rows.length ? Math.round((present / rows.length) * 100) : 0,
        onTime: Math.max(0, present - late),
        late,
        onLeave,
      };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHr, dashboard, canViewTeam, manageRows]);

  const report = useMemo(
    () => tab === 'reports' ? (reportQuery.data ?? []) : (dashboard?.monthly ?? []),
    [tab, reportQuery.data, dashboard?.monthly],
  );

  const tabs = isHr
    ? [
      { id: 'dashboard', label: 'Dashboard', icon: CalendarDays },
      { id: 'manage', label: 'Manage attendance', icon: UserCog },
      { id: 'team-leave', label: 'Team Leave & Summary', icon: Users },
      ...(isAdminOnly ? [{ id: 'leave-personas', label: 'Leave Personas', icon: Users }] : []),
      { id: 'records', label: 'Records', icon: FileClock },
      { id: 'reports', label: 'Monthly reports', icon: Download },
      { id: 'corrections', label: 'Corrections', icon: ShieldCheck },
      { id: 'settings', label: 'Settings', icon: Settings2 },
    ]
    : isManager
      ? [
        { id: 'dashboard', label: 'Dashboard', icon: CalendarDays },
        { id: 'team-leave', label: 'Team Leave & Summary', icon: Users },
        { id: 'history', label: 'History', icon: FileClock },
        { id: 'corrections', label: 'Corrections', icon: ShieldCheck },
      ]
      : [
        { id: 'overview', label: 'My attendance', icon: Clock3 },
        { id: 'history', label: 'History', icon: CalendarDays },
        { id: 'corrections', label: 'Corrections', icon: ShieldCheck },
      ];

  const openEdit = (record: AttendanceRecord) => {
    setEditingRecord(record);
    setEditCheckIn(timeInputInZone(record.checkIn, timeZone));
    setEditCheckOut(timeInputInZone(record.checkOut, timeZone));
    setEditNotes(record.notes ?? '');
  };

  const exportReport = () => {
    const columns = [
      'Employee', 'Department', 'Working days', 'Present', 'Absent', 'Half days', 'Late days',
      'On time', 'Working hours', 'Expected hours', 'Attendance %', 'Half-day deduction',
      'Late minutes', 'Early departure minutes', 'Overtime minutes',
    ];
    const rows: (string | number)[][] = report.map((entry) => [
      `${entry.user.firstName} ${entry.user.lastName}`,
      entry.user.department?.name ?? '',
      entry.totalWorkingDays,
      entry.presentDays,
      entry.absentDays,
      entry.halfDays,
      entry.lateDays,
      entry.onTimeDays,
      (entry.workingMinutes / 60).toFixed(2),
      (entry.expectedMinutes / 60).toFixed(2),
      entry.attendancePercentage,
      entry.halfDayDeductionEquivalent,
      entry.lateMinutes,
      entry.earlyDepartureMinutes,
      entry.overtimeMinutes,
    ]);
    const csv = [columns, ...rows].map((row) =>
      row.map((cell: string | number) => `"${String(cell).replaceAll('"', '""')}"`).join(','),
    ).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-${month}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const todayPhoto =
    activeSession?.checkInPhotoUrl
    ?? [...todaySessions].reverse().find((s) => s.checkInPhotoUrl)?.checkInPhotoUrl
    ?? [...todaySessions].reverse().find((s) => s.checkOutPhotoUrl)?.checkOutPhotoUrl
    ?? null;

  const clockLabel = `${new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(clock)}, ${new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(clock)} • ${istTime} ${tzBadge(timeZone)}`;

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-hidden animate-fade-in">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-zinc-500">
          Workspace <span className="mx-1 text-slate-300 dark:text-zinc-600">/</span> Attendance
        </p>
        <div className="mt-1 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Attendance &amp; Workforce Insights</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Photo-verified punch-in, real-time tracking &amp; team presence insights</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
              <Clock3 className="h-3.5 w-3.5 text-emerald-500" />
              {clockLabel}
            </span>
            {role === 'admin' && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-1.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/40">
                <ShieldCheck className="h-3.5 w-3.5" />Admin Control Center
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="no-scrollbar -mx-1 flex max-w-full items-center gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-semibold transition',
              tab === id
                ? 'border-[#0D9468] bg-[#0D9468] text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100',
            )}
          >
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {todayQuery.isError && (
        <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-400">
          Could not load your attendance. {errorMessage(todayQuery.error)}
        </div>
      )}

      {(tab === 'overview' || tab === 'dashboard') && (
        <div className="space-y-5">
          {/* Workforce insight cards */}
          {insightCards.length > 0 && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {insightCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-[#111113]">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', card.iconCls)}><Icon className="h-4 w-4" /></span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide', card.badge)}>Live</span>
                    </div>
                    <p className="mt-3 text-lg font-extrabold tabular-nums text-slate-900 dark:text-zinc-100">{card.value}</p>
                    <p className="mt-0.5 text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">{card.sub}</p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Shift & policy strip with punch actions */}
          <Card className="card-premium">
            <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"><Clock3 className="h-5 w-5" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-zinc-100">Office Shift {formatShiftTime(activeSettings?.officeStartTime)} – {formatShiftTime(activeSettings?.officeEndTime)} ({tzBadge(timeZone)})</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">Half-Day Cutoff: {formatShiftTime(activeSettings?.halfDayCutoffTime ?? '11:00')} · punch-in after this is marked Half Day</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCameraAction('check-in')}
                  disabled={todayQuery.isPending || !!activeSession}
                  className="relative flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-500/25 transition hover:from-emerald-600 hover:to-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {liveStatus === 'working' && (
                    <span className="absolute -left-1 -top-1 flex h-3 w-3">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-white" />
                    </span>
                  )}
                  <LogIn className="h-4 w-4" />
                  {activeSession ? `Check-in • ${formatClockDuration(liveSeconds)}` : 'Check-in'}
                </button>
                <button
                  type="button"
                  onClick={() => setCameraAction('check-out')}
                  disabled={todayQuery.isPending || !activeSession}
                  className="flex items-center gap-2 rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/40 dark:bg-transparent dark:text-rose-400 dark:hover:bg-rose-500/10"
                >
                  <LogOut className="h-4 w-4" />Check-out
                </button>
              </div>
            </CardContent>
          </Card>

          {user?.id && <WeeklyTimeline userId={user.id} timeZone={timeZone} settings={activeSettings} metrics={workforceMetrics} />}

          <div className="grid min-w-0 gap-5 lg:grid-cols-2">
            <Card className="card-premium min-w-0">
              <CardContent className="p-5 sm:p-6">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="relative shrink-0">
                      <UserAvatar user={user ?? null} className="h-14 w-14" textClassName="text-sm" />
                      {liveStatus === 'working' && (
                        <span className="absolute -bottom-1 -right-1 flex h-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[8px] font-extrabold uppercase text-white ring-2 ring-white dark:ring-[#111827]">Live</span>
                      )}
                    </div>
                    <div className="min-w-0 break-words">
                      <p className="text-base font-bold text-gray-900 dark:text-zinc-100">{user?.firstName} {user?.lastName}</p>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">{displayRole} · {shiftLabel} ({tzBadge(timeZone)})</p>
                      <div className="mt-1.5"><StatusBadge status={badgeStatus} /></div>
                    </div>
                  </div>
                  <div className="shrink-0 text-left sm:text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">Live timer</p>
                    <p className={cn('mt-0.5 text-2xl font-bold tabular-nums tracking-tight sm:text-3xl', liveStatus === 'working' ? 'text-emerald-500' : 'text-gray-900 dark:text-zinc-100')}>
                      {formatClockDuration(liveSeconds)}
                    </p>
                  </div>
                </div>
                <div className="mt-5 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setCameraAction('check-in')}
                    disabled={todayQuery.isPending || !!activeSession}
                    className="flex min-h-[52px] w-full flex-col items-center justify-center rounded-xl bg-[#0D9468] px-4 py-3 text-center text-white transition-colors hover:bg-[#0A7A55] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2 text-sm font-bold"><LogIn className="h-4 w-4" />Punch In</span>
                    <span className="mt-0.5 max-w-full whitespace-normal px-2 text-[11px] font-medium text-emerald-50/90">
                      {activeSession ? `Punched in at ${formatTime(activeSession.checkIn, timeZone)}` : 'Photo-verified punch in'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraAction('check-out')}
                    disabled={todayQuery.isPending || !activeSession}
                    className="flex min-h-[52px] w-full flex-col items-center justify-center rounded-xl bg-gradient-to-r from-[#F97316] to-[#EF4444] px-4 py-3 text-center text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2 text-sm font-bold"><LogOut className="h-4 w-4" />Punch Out &amp; End Session</span>
                    <span className="mt-0.5 max-w-full whitespace-normal px-2 text-[11px] font-medium text-white/85">{activeSession ? 'End shift & verify photo' : 'No active session'}</span>
                  </button>
                </div>
                {/* My Attendance & Leave Summary — visible to every role */}
                <div className="mt-4 grid w-full min-w-0 grid-cols-2 gap-2.5">
                  {([
                    ['Present Days', monthly?.presentDays ?? 0, 'text-emerald-600 dark:text-emerald-400'],
                    ['Half Days', monthly?.halfDays ?? 0, 'text-orange-600 dark:text-orange-400'],
                    ['Leaves Taken', monthly?.leaveDays ?? 0, 'text-violet-600 dark:text-violet-400'],
                    ['Absent Days', monthly?.absentDays ?? 0, 'text-rose-600 dark:text-rose-400'],
                    ['Leave Balance', today?.leaveBalance ?? null, 'text-sky-600 dark:text-sky-400'],
                  ] as const).map(([label, value, cls], index) => (
                    <div key={label} className={cn('min-w-0 rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80', index === 4 && 'col-span-2')}>
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">{label}</p>
                      <p className={cn('mt-0.5 text-lg font-extrabold tabular-nums', cls)}>
                        {value === null ? 'N/A' : typeof value === 'number' && label === 'Leave Balance' ? `${value} left` : value}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex min-w-0 items-center gap-3 border-t border-gray-100 pt-4 dark:border-zinc-800">
                  {todayPhoto ? (
                    <ProtectedThumb url={todayPhoto} onSelect={setSelectedPhoto} className="h-10 w-10 shrink-0 rounded-lg border border-gray-200 object-cover dark:border-zinc-700" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300 dark:bg-zinc-800 dark:text-zinc-600"><ImageIcon className="h-4 w-4" /></span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-gray-500 dark:text-zinc-400">
                      {todayPhoto
                        ? <>Verification snapshot · {formatTime(todaySessions[0]?.checkIn ?? null, timeZone)} {tzBadge(timeZone)} • Photo Verified ✓ · <button type="button" onClick={() => todayPhoto && setSelectedPhoto(todayPhoto)} className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400">tap to enlarge</button></>
                        : 'No verification photo yet today'}
                    </p>
                    {!!today?.sessions?.length && (
                      <p className="mt-0.5 truncate text-[10.5px] text-gray-400 dark:text-zinc-500">
                        {today.sessions.map((session: AttendanceSession, index: number) => (
                          <span key={session.id}>
                            {index > 0 && ' · '}Session {index + 1}: in {formatTime(session.checkIn, timeZone)}{session.checkOut ? `, out ${formatTime(session.checkOut, timeZone)}` : ', ongoing'}
                          </span>
                        ))}
                      </p>
                    )}
                  </div>
                  {todayMetrics?.lateMinutes > 0 && (
                    <span className="shrink-0 text-xs font-semibold text-amber-600 dark:text-amber-400">{todayMetrics.lateMinutes} min late</span>
                  )}
                </div>
              </CardContent>
            </Card>

            {canViewTeam ? (
              <Card className="card-premium min-w-0">
                <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
                  <div>
                    <CardTitle>Live Team Presence</CardTitle>
                    <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Today, {dashboard?.date ? formatDate(dashboard.date, timeZone) : formatDate(clock, timeZone)} · {dashboard?.totalEmployees ?? manageRows.length} employees</p>
                  </div>
                  <Users className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </CardHeader>
                <CardContent>
                  {manageTodayQuery.isPending ? (
                    <p className="py-8 text-sm text-gray-400 dark:text-zinc-500">Loading attendance summary…</p>
                  ) : isHr && dashboardQuery.isError && manageTodayQuery.isError ? (
                    <p role="alert" className="py-8 text-sm text-rose-600 dark:text-rose-400">Could not load team attendance.</p>
                  ) : (
                    <div className="grid w-full min-w-0 grid-cols-2 gap-3">
                      {presenceMetrics.map((m) => (
                        <div key={m.key} className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-gray-500 dark:text-zinc-400">{m.label}</p>
                            <p className={cn('mt-0.5 text-xl font-extrabold tabular-nums', m.valueCls)}>{m.count}</p>
                          </div>
                          <FacePile users={m.users} muted={m.muted} />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card className="card-premium min-w-0">
                <CardHeader className="pb-3"><CardTitle>This month</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{monthly?.totalWorkingDays ?? 0} scheduled working days to date</p></CardHeader>
                <CardContent>
                  <div className="grid w-full min-w-0 grid-cols-2 gap-3">
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">Present days</p><p className="mt-1 text-xl font-semibold text-gray-900 dark:text-zinc-100">{monthly?.presentDays ?? 0}</p></div>
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">Attendance</p><p className="mt-1 text-xl font-semibold text-brand-700 dark:text-brand-300">{monthly?.attendancePercentage ?? 0}%</p></div>
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">Working hours</p><p className="mt-1 text-xl font-semibold text-gray-900 dark:text-zinc-100">{formatDuration(monthly?.workingMinutes ?? 0)}</p></div>
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">This week</p><p className="mt-1 text-xl font-semibold text-gray-900 dark:text-zinc-100">{formatDuration(today?.weeklyMinutes ?? 0)}</p></div>
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">Half days</p><p className="mt-1 text-xl font-semibold text-orange-700 dark:text-orange-400">{monthly?.halfDays ?? 0}<span className="ml-1 text-[11px] font-normal text-gray-400 dark:text-zinc-500">· {monthly?.halfDayDeductionEquivalent ?? 0} day deduction</span></p></div>
                    <div className="rounded-xl bg-gray-50/80 p-3 dark:bg-[#1B1B1D]/80"><p className="text-xs text-gray-500 dark:text-zinc-400">Late days</p><p className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-400">{monthly?.lateDays ?? 0}</p></div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {canViewTeam && (
            <>
              <Card className="card-premium min-w-0">
                <CardContent className="p-5">
                  <OnShiftSlider rows={onShiftRows} timeZone={timeZone} onSelectPhoto={setSelectedPhoto} />
                </CardContent>
              </Card>
              <AttendanceManagePanel
                timeZone={timeZone}
                shiftLabel={shiftLabel}
                title="Team Attendance Overview & Records"
                showDatePicker={false}
                onSelectPhoto={setSelectedPhoto}
                onChanged={invalidateAttendance}
              />
            </>
          )}
        </div>
      )}

      {tab === 'team-leave' && canViewTeam && (
        <TeamLeaveSummary timeZone={timeZone} onSelectPhoto={setSelectedPhoto} />
      )}

      {tab === 'leave-personas' && isAdminOnly && (
        <LeavePersonaView timeZone={timeZone} />
      )}

      {tab === 'reports' && isHr && (
        <Card className="card-premium">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div><CardTitle>Monthly attendance report</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Working-day totals, hours, punctuality and half-day deductions</p></div>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Report month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="h-9 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 text-sm text-gray-600 dark:text-zinc-400" />
              <Button type="button" variant="outline" onClick={exportReport} disabled={!report.length}><Download className="h-4 w-4" />Export CSV</Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {reportQuery.isError && <p role="alert" className="px-5 py-4 text-sm text-rose-600 dark:text-rose-400">Could not load monthly reports. {errorMessage(reportQuery.error)}</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1150px] text-left">
                <thead><tr className="border-y border-gray-100 bg-gray-50/60 dark:bg-[#1B1B1D]/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  <th className="px-4 py-3">Employee</th><th className="px-4 py-3">Working days</th><th className="px-4 py-3">Present</th><th className="px-4 py-3">Absent</th><th className="px-4 py-3">Half days</th><th className="px-4 py-3">Deduction</th><th className="px-4 py-3">Late / on time</th><th className="px-4 py-3">Hours</th><th className="px-4 py-3">Expected hours</th><th className="px-4 py-3">Attendance</th>
                </tr></thead>
                <tbody>
                  {reportQuery.isPending && <tr><td colSpan={10} className="px-4 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading monthly report…</td></tr>}
                  {report.map((entry) => (
                    <tr key={entry.user.id} className="border-b border-gray-50 hover:bg-gray-50/50 dark:bg-[#1B1B1D]/50">
                      <td className="px-4 py-3"><p className="text-sm font-medium text-gray-800 dark:text-zinc-200">{entry.user.firstName} {entry.user.lastName}</p><p className="text-[11px] text-gray-400 dark:text-zinc-500">{entry.user.department?.name ?? entry.user.email}</p></td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.totalWorkingDays}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.presentDays}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.absentDays}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.halfDays}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.halfDayDeductionEquivalent} days</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{entry.lateDays} / {entry.onTimeDays}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{formatDuration(entry.workingMinutes)}</td><td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{formatDuration(entry.expectedMinutes)}</td><td className="px-4 py-3 text-sm font-semibold text-brand-700 dark:text-brand-300">{entry.attendancePercentage}%</td>
                    </tr>
                  ))}
                  {!report.length && !reportQuery.isPending && <tr><td colSpan={10} className="px-4 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No attendance for this month.</td></tr>}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'manage' && isHr && (
        <AttendanceManagePanel timeZone={timeZone} shiftLabel={shiftLabel} onSelectPhoto={setSelectedPhoto} onChanged={invalidateAttendance} />
      )}

      {(tab === 'records' || tab === 'history') && (
        <Card className="card-premium">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div><CardTitle>{isHr ? 'Attendance records' : 'My attendance history'}</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Punch sessions, hours, punctuality and verification photos{!canViewTeam && today?.leaveBalance != null ? ` · Leave balance: ${today.leaveBalance} days` : ''}</p></div>
            <div className="flex flex-wrap gap-2">
              {isHr && <label className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 dark:text-zinc-500" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employees" className="h-9 w-48 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] pl-8 pr-3 text-sm outline-none focus:border-brand-400" /></label>}
              <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 text-sm text-gray-600 dark:text-zinc-400">
                <option value="">All statuses</option>
                <option value="on_time">On time</option><option value="slightly_late">Slightly late</option><option value="late">Late</option><option value="half_day">Half day</option><option value="absent">Absent</option><option value="present">Present</option><option value="on_leave">On leave</option>
              </select>
              <input aria-label="Filter attendance month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="h-9 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 text-sm text-gray-600 dark:text-zinc-400" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {historyQuery.isError && <p role="alert" className="px-5 py-4 text-sm text-rose-600 dark:text-rose-400">Could not load records. {errorMessage(historyQuery.error)}</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left">
                <thead><tr className="border-y border-gray-100 bg-gray-50/60 dark:bg-[#1B1B1D]/60 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  {isHr && <th className="px-4 py-3">Employee</th>}<th className="px-4 py-3">Date</th><th className="px-4 py-3">Punch in</th><th className="px-4 py-3">Punch out</th><th className="px-4 py-3">Working hours</th><th className="px-4 py-3">Late / early</th><th className="px-4 py-3">Status</th>{isHr && <th className="px-4 py-3">Action</th>}
                </tr></thead>
                <tbody>
                  {historyQuery.isPending && <tr><td colSpan={isHr ? 8 : 6} className="px-4 py-10 text-center text-sm text-gray-400 dark:text-zinc-500">Loading attendance…</td></tr>}
                  {history.map((record) => {
                    const first = record.sessions[0];
                    const last = record.sessions[record.sessions.length - 1];
                    return (
                      <tr key={record.id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/50 dark:bg-[#1B1B1D]/50">
                        {isHr && <td className="px-4 py-3"><p className="text-sm font-medium text-gray-800 dark:text-zinc-200">{record.user?.firstName} {record.user?.lastName}</p><p className="text-[11px] text-gray-400 dark:text-zinc-500">{record.user?.department?.name ?? 'No department'}</p></td>}
                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">{formatDate(record.date, timeZone)}</td>
                        <td className="px-4 py-3"><div className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">{formatTime(record.checkIn, timeZone)}<PhotoButton url={first?.checkInPhotoUrl ?? null} label="Photo" onSelect={setSelectedPhoto} /></div></td>
                        <td className="px-4 py-3"><div className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">{formatTime(record.checkOut, timeZone)}<PhotoButton url={last?.checkOutPhotoUrl ?? null} label="Photo" onSelect={setSelectedPhoto} /></div></td>
                        <td className="px-4 py-3 text-sm text-gray-700 dark:text-zinc-300">{record.totalHours !== null ? `${record.totalHours}h` : record.checkIn && !record.checkOut ? 'Ongoing' : '—'}</td>
                        <td className="px-4 py-3 text-xs text-gray-500 dark:text-zinc-400">{record.lateMinutes ? `${record.lateMinutes}m late` : '—'}{record.earlyDepartureMinutes ? ` · ${record.earlyDepartureMinutes}m early` : ''}</td>
                        <td className="px-4 py-3"><StatusBadge status={record.status} /></td>
                        {isHr && <td className="px-4 py-3"><Button type="button" size="sm" variant="outline" onClick={() => openEdit(record)}>Edit</Button></td>}
                      </tr>
                    );
                  })}
                  {!history.length && !historyQuery.isPending && <tr><td colSpan={isHr ? 8 : 6} className="px-4 py-12 text-center text-sm text-gray-400 dark:text-zinc-500">No attendance records for this month.</td></tr>}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'corrections' && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          {!isHr && (
            <Card className="card-premium">
              <CardHeader><CardTitle>Request an attendance correction</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Explain the missed or incorrect punch. HR will review it.</p></CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submitCorrection.mutate(); }}>
                  <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Attendance date<DateTimePicker mode="date" value={correctionDateValue} onChange={setCorrectionDate} className="h-10" /></label>
                  <div className="grid w-full min-w-0 grid-cols-2 gap-3">
                    <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Requested punch in<DateTimePicker mode="time" value={correctionCheckIn} onChange={setCorrectionCheckIn} className="h-10" /></label>
                    <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Requested punch out<DateTimePicker mode="time" value={correctionCheckOut} onChange={setCorrectionCheckOut} className="h-10" /></label>
                  </div>
                  <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Reason<textarea required maxLength={1000} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} rows={3} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm" placeholder="Add context for the correction" /></label>
                  <Button type="submit" disabled={submitCorrection.isPending} className="gradient-brand-btn text-white">Submit for review</Button>
                </form>
              </CardContent>
            </Card>
          )}
          <Card className="card-premium">
            <CardHeader><CardTitle>{isHr ? 'Pending correction requests' : 'My correction requests'}</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{isHr ? 'Review employee-submitted corrections.' : 'Track the approval status of your requests.'}</p></CardHeader>
            <CardContent className="space-y-3">
              {correctionsQuery.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Could not load correction requests. {errorMessage(correctionsQuery.error)}</p>}
              {correctionsQuery.isPending && <p className="text-sm text-gray-400 dark:text-zinc-500">Loading correction requests…</p>}
              {(correctionsQuery.data ?? []).map((correction) => (
                <div key={correction.id} className="rounded-xl border border-gray-100 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">{correction.user ? `${correction.user.firstName} ${correction.user.lastName}` : formatDate(correction.date, timeZone)}</p>
                      <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{formatDate(correction.date, timeZone)} · Submitted by {correction.requestedBy ? `${correction.requestedBy.firstName} ${correction.requestedBy.lastName}` : 'you'}</p>
                    </div>
                    <StatusBadge status={correction.status} />
                  </div>
                  <p className="mt-3 text-sm text-gray-700 dark:text-zinc-300">{correction.reason}</p>
                  <p className="mt-2 text-xs text-gray-500 dark:text-zinc-400">
                    Requested: {correction.requestedCheckIn ? formatTime(correction.requestedCheckIn, timeZone) : '—'} – {correction.requestedCheckOut ? formatTime(correction.requestedCheckOut, timeZone) : '—'}
                  </p>
                  {correction.reviewNotes && <p className="mt-2 text-xs text-gray-500 dark:text-zinc-400">Review note: {correction.reviewNotes}</p>}
                  {isHr && correction.status === 'pending' && (
                    <div className="mt-3 flex gap-2">
                      <Button type="button" size="sm" onClick={() => decideCorrection.mutate({ id: correction.id, status: 'approved' })} disabled={decideCorrection.isPending}><Check className="h-3.5 w-3.5" />Approve</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => decideCorrection.mutate({ id: correction.id, status: 'rejected' })} disabled={decideCorrection.isPending}><X className="h-3.5 w-3.5" />Reject</Button>
                    </div>
                  )}
                </div>
              ))}
              {!correctionsQuery.isPending && !(correctionsQuery.data ?? []).length && <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">No correction requests.</p>}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'settings' && isHr && (
        <div className="space-y-5">
          {isAdminOnly && (
            <Card className="card-premium">
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  Office Shift &amp; Timing Settings
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-inset ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/40">
                    <ShieldCheck className="h-3 w-3" /> Admin Only
                  </span>
                </CardTitle>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Punch-in after the half-day cutoff is automatically marked Half Day.</p>
              </CardHeader>
              <CardContent>
                {settingsQuery.isError && <p role="alert" className="mb-4 text-sm text-rose-600 dark:text-rose-400">Could not load attendance settings. {errorMessage(settingsQuery.error)}</p>}
                {!activeSettings ? (
                  <p className="text-sm text-gray-400 dark:text-zinc-500">{settingsQuery.isPending ? 'Loading settings…' : 'Settings unavailable.'}</p>
                ) : (
                  <form
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end"
                    onSubmit={(event) => { event.preventDefault(); saveShift.mutate(activeSettings); }}
                  >
                    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Office start<DateTimePicker mode="time" value={activeSettings.officeStartTime} onChange={(v) => setSettingsForm({ ...activeSettings, officeStartTime: v })} className="h-10" /></label>
                    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Office end<DateTimePicker mode="time" value={activeSettings.officeEndTime} onChange={(v) => setSettingsForm({ ...activeSettings, officeEndTime: v })} className="h-10" /></label>
                    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Half-day cutoff<DateTimePicker mode="time" value={activeSettings.halfDayCutoffTime ?? '11:00'} onChange={(v) => setSettingsForm({ ...activeSettings, halfDayCutoffTime: v })} className="h-10" /></label>
                    <Button type="submit" disabled={saveShift.isPending} className="gradient-brand-btn h-10 text-white">
                      {saveShift.isPending ? 'Saving…' : 'Save Shift Settings'}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          )}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <Card className="card-premium">
            <CardHeader><CardTitle>Attendance policy</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Policy is applied using the organization time zone: {activeSettings?.timeZone ?? '…'}</p></CardHeader>
            <CardContent>
              {settingsQuery.isError && <p role="alert" className="mb-4 text-sm text-rose-600 dark:text-rose-400">Could not load attendance settings. {errorMessage(settingsQuery.error)}</p>}
              {!activeSettings && settingsQuery.isPending ? <p className="text-sm text-gray-400 dark:text-zinc-500">Loading settings…</p> : activeSettings && (
                <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); updateSettings.mutate(activeSettings); }}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <NumberInput label="Grace period (minutes)" value={activeSettings.gracePeriodMinutes} onChange={(value) => setSettingsForm({ ...activeSettings, gracePeriodMinutes: value })} />
                    <NumberInput label="Break deduction (minutes)" value={activeSettings.breakDeductionMinutes} onChange={(value) => setSettingsForm({ ...activeSettings, breakDeductionMinutes: value })} />
                    <NumberInput label="Minimum full-day hours (minutes)" value={activeSettings.fullDayMinimumMinutes} onChange={(value) => setSettingsForm({ ...activeSettings, fullDayMinimumMinutes: value })} />
                    <NumberInput label="Half-day threshold (minutes)" value={activeSettings.halfDayMinimumMinutes} onChange={(value) => setSettingsForm({ ...activeSettings, halfDayMinimumMinutes: value })} />
                    <NumberInput label="Half days per full-day deduction" value={activeSettings.halfDaysPerDeduction} min={1} onChange={(value) => setSettingsForm({ ...activeSettings, halfDaysPerDeduction: value })} />
                    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Below half-day threshold<select value={activeSettings.belowHalfDayStatus} onChange={(event) => setSettingsForm({ ...activeSettings, belowHalfDayStatus: event.target.value })} className="h-10 w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 text-sm"><option value="absent">Absent</option><option value="half_day">Half day</option></select></label>
                    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Overtime calculation<select value={activeSettings.overtimeMode} onChange={(event) => setSettingsForm({ ...activeSettings, overtimeMode: event.target.value })} className="h-10 w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 text-sm"><option value="after_shift_end">After office end</option><option value="after_expected_hours">After expected daily hours</option></select></label>
                    <label className="flex items-center gap-2 self-end rounded-lg border border-gray-100 px-3 py-2.5 text-xs text-gray-600 dark:text-zinc-400"><input type="checkbox" checked={activeSettings.trackEarlyDeparture} onChange={(event) => setSettingsForm({ ...activeSettings, trackEarlyDeparture: event.target.checked })} className="accent-brand-600" />Track early departures</label>
                  </div>
                  <div className="rounded-xl border border-gray-100 p-4">
                    <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Weekly non-working days</p>
                    <div className="mt-3 flex flex-wrap gap-3">
                      {WEEKDAYS.map((day) => (
                        <label key={day} className="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400"><input type="checkbox" checked={activeSettings.weeklyOffDays.includes(day)} onChange={(event) => setSettingsForm({
                          ...activeSettings,
                          weeklyOffDays: event.target.checked ? [...activeSettings.weeklyOffDays, day] : activeSettings.weeklyOffDays.filter((item) => item !== day),
                        })} className="accent-brand-600" />{day}</label>
                      ))}
                    </div>
                    <label className="mt-4 inline-flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400"><input type="checkbox" checked={activeSettings.firstSaturdayOff} onChange={(event) => setSettingsForm({ ...activeSettings, firstSaturdayOff: event.target.checked })} className="accent-brand-600" />First Saturday of each month is non-working</label>
                  </div>
                  <Button type="submit" disabled={updateSettings.isPending} className="gradient-brand-btn text-white">Save attendance policy</Button>
                </form>
              )}
            </CardContent>
          </Card>
          <Card className="card-premium">
            <CardHeader><CardTitle>Company holidays</CardTitle><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">Holidays are excluded from scheduled working days.</p></CardHeader>
            <CardContent className="space-y-4">
              <form className="grid gap-2 sm:grid-cols-[1fr_150px_auto]" onSubmit={(event) => { event.preventDefault(); addHoliday.mutate(); }}>
                <input required value={holidayName} onChange={(event) => setHolidayName(event.target.value)} placeholder="Holiday name" className="h-10 rounded-lg border border-gray-200 dark:border-zinc-800 px-3 text-sm" />
                <DateTimePicker mode="date" value={holidayDate} onChange={setHolidayDate} className="h-10" />
                <Button type="submit" disabled={addHoliday.isPending}>Add holiday</Button>
              </form>
              {holidaysQuery.isError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Could not load company holidays. {errorMessage(holidaysQuery.error)}</p>}
              <div className="divide-y divide-gray-100">
                {(holidaysQuery.data ?? []).map((holiday) => (
                  <div key={holiday.id} className="flex items-center justify-between gap-3 py-3">
                    <div><p className="text-sm font-medium text-gray-800 dark:text-zinc-200">{holiday.name}</p><p className="mt-0.5 text-xs text-gray-400 dark:text-zinc-500">{formatDate(holiday.date, timeZone)}</p></div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => removeHoliday.mutate(holiday.id)} disabled={removeHoliday.isPending} aria-label={`Remove ${holiday.name}`}><X className="h-4 w-4 text-gray-400 dark:text-zinc-500" /></Button>
                  </div>
                ))}
                {!holidaysQuery.isPending && !(holidaysQuery.data ?? []).length && <p className="py-7 text-center text-sm text-gray-400 dark:text-zinc-500">No company holidays configured.</p>}
              </div>
            </CardContent>
          </Card>
        </div>
        </div>
      )}

      {cameraAction && <AttendanceCamera action={cameraAction} onClose={() => setCameraAction(null)} onComplete={(fresh: any) => {
        const wasCheckOut = cameraAction === 'check-out';
        setCameraAction(null);
        if (!fresh) { invalidateAttendance(); return; }
        queryClient.setQueryData(['attendance-today'], fresh);
        invalidateAttendance();
        const tz = fresh.timeZone || timeZone;
        const sessions: AttendanceSession[] = fresh.sessions ?? fresh.record?.sessions ?? [];
        const last = sessions[sessions.length - 1];
        const cutoffLabel = formatShiftTime(fresh.settings?.halfDayCutoffTime || today?.settings?.halfDayCutoffTime || '11:00');
        const halfDayNote = `After the ${cutoffLabel} cutoff — recorded as a half day.`;
        if (wasCheckOut && last?.checkIn && last?.checkOut) {
          const totalMin = Math.max(0, Math.round((new Date(last.checkOut).getTime() - new Date(last.checkIn).getTime()) / 60000));
          toast.success(
            `Punched out • ${formatTime(last.checkIn, tz)} → ${formatTime(last.checkOut, tz)} • ${formatDuration(totalMin)} total`,
            fresh.metrics?.checkInAfterCutoff ? halfDayNote : undefined,
          );
        } else if (!wasCheckOut && last?.checkIn) {
          setPunchSuccess({ photo: last.checkInPhotoUrl ?? null, checkIn: last.checkIn });
          toast.success(
            `Punched in at ${formatTime(last.checkIn, tz)} ${tzBadge(tz)} • Photo Verified ✓`,
            fresh.metrics?.checkInAfterCutoff ? halfDayNote : 'Live timer started.',
          );
        }
      }} onSync={() => { setCameraAction(null); invalidateAttendance(); }} />}
      {punchSuccess && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="punch-success-title">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-emerald-200/60 bg-white shadow-2xl dark:border-emerald-500/30 dark:bg-[#111113]">
            <div className="flex items-center gap-2 border-b border-emerald-100 bg-emerald-50/70 px-6 py-3 dark:border-emerald-500/20 dark:bg-emerald-500/10">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#059669] text-white">
                <Check className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">Photo-Verified Attendance</h2>
            </div>
            <div className="grid sm:grid-cols-2">
              <div className="bg-[#059669] p-6 text-white">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 ring-2 ring-white/40">
                  <Check className="h-5 w-5" />
                </span>
                <h2 id="punch-success-title" className="mt-4 text-lg font-extrabold tracking-tight">Check In Success!</h2>
                <p className="mt-1 text-xs font-medium text-emerald-50/90">
                  Face verified • Checked in at {formatTime(punchSuccess.checkIn, timeZone)} {tzBadge(timeZone)}
                </p>
              </div>
              <div className="relative flex items-center justify-center overflow-hidden bg-slate-100 p-5 dark:bg-zinc-900">
                {punchSuccess.photo ? (
                  <ProtectedThumb url={punchSuccess.photo} className="h-36 w-36 overflow-hidden rounded-2xl border-2 border-emerald-400 shadow-lg" imgClassName="object-cover" />
                ) : (
                  <UserAvatar user={user ?? null} className="h-36 w-36" textClassName="text-2xl" />
                )}
                {/* emerald scanning corners */}
                <span className="pointer-events-none absolute left-2 top-2 h-5 w-5 rounded-tl-lg border-l-[3px] border-t-[3px] border-emerald-400" />
                <span className="pointer-events-none absolute right-2 top-2 h-5 w-5 rounded-tr-lg border-r-[3px] border-t-[3px] border-emerald-400" />
                <span className="pointer-events-none absolute bottom-2 left-2 h-5 w-5 rounded-bl-lg border-b-[3px] border-l-[3px] border-emerald-400" />
                <span className="pointer-events-none absolute bottom-2 right-2 h-5 w-5 rounded-br-lg border-b-[3px] border-r-[3px] border-emerald-400" />
              </div>
            </div>
            <div className="px-6 py-4 text-center">
              <p className="text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-zinc-100">{formatHms(liveSeconds)} Hrs</p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                {formatDate(today?.date ?? null, timeZone)} • {formatTime(punchSuccess.checkIn, timeZone)} {tzBadge(timeZone)}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-zinc-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => { setPunchSuccess(null); setTab(isHr ? 'records' : 'history'); }}
              >View Day Log</Button>
              <Button
                type="button"
                onClick={() => setPunchSuccess(null)}
                className="bg-[#059669] text-white hover:bg-[#047857]"
              >Done</Button>
            </div>
          </div>
        </div>
      )}
      {selectedPhoto && <ProtectedPhotoDialog url={selectedPhoto} onClose={() => setSelectedPhoto('')} />}
      {editingRecord && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-attendance-title">
          <div className="w-[95vw] sm:w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-center justify-between"><div><h2 id="edit-attendance-title" className="font-semibold text-gray-900 dark:text-zinc-100">Correct attendance record</h2><p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{editingRecord.user?.firstName} {editingRecord.user?.lastName} · {formatDate(editingRecord.date, timeZone)}</p></div><Button type="button" variant="ghost" size="icon" onClick={() => setEditingRecord(null)} aria-label="Close"><X className="h-4 w-4" /></Button></div>
            <form className="mt-5 space-y-4" onSubmit={(event) => {
              event.preventDefault();
              const values: Record<string, string> = { notes: editNotes };
              if (editCheckIn) values.checkInTime = editCheckIn;
              if (editCheckOut) values.checkOutTime = editCheckOut;
              editAttendance.mutate({ id: editingRecord.id, values });
            }}>
              <div className="grid w-full min-w-0 grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Punch in<DateTimePicker mode="time" value={editCheckIn} onChange={setEditCheckIn} className="h-10" /></label>
                <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Punch out<DateTimePicker mode="time" value={editCheckOut} onChange={setEditCheckOut} className="h-10" /></label>
              </div>
              <label className="block space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">Attendance note<textarea value={editNotes} onChange={(event) => setEditNotes(event.target.value)} rows={3} maxLength={1000} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm" /></label>
              <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setEditingRecord(null)}>Cancel</Button><Button type="submit" disabled={editAttendance.isPending}>Save correction</Button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function NumberInput({ label, value, min = 0, onChange }: { label: string; value: number; min?: number; onChange: (value: number) => void }) {
  return (
    <label className="space-y-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400">{label}
      <input type="number" min={min} max={1440} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} className="h-10 w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 text-sm" />
    </label>
  );
}
