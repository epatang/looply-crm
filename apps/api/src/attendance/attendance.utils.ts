export interface AttendancePolicy {
  officeStartTime: string;
  officeEndTime: string;
  /** Org-local HH:mm punch-in cutoff; after this the day is a half day. */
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
}

export interface AttendanceSessionValue {
  checkIn: Date;
  checkOut: Date | null;
}

export interface DailyAttendanceMetrics {
  firstCheckIn: Date | null;
  lastCheckOut: Date | null;
  workingMinutes: number;
  completedWorkingMinutes: number;
  ongoingMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  status: string;
  isHalfDay: boolean;
  isOngoing: boolean;
  /** True when the first punch-in landed after the 11:00 org-local cutoff. */
  checkInAfterCutoff: boolean;
}

/** Punch-in cutoff (org-local HH:mm): after this, the day is a half day. */
export const HALF_DAY_CHECK_IN_CUTOFF = '11:00';

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dateFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function getLocalDateKey(date: Date, timeZone: string): string {
  const parts = getDateFormatter(timeZone).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function localDateTimeToUtc(dateKey: string, time: string, timeZone: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  if (
    !year || !month || !day || !Number.isInteger(hour) || !Number.isInteger(minute) ||
    hour < 0 || hour > 23 || minute < 0 || minute > 59
  ) {
    throw new RangeError('Invalid local date or time');
  }

  const expectedUtc = Date.UTC(year, month - 1, day, hour, minute);
  let candidateUtc = expectedUtc;
  const formatter = getDateFormatter(timeZone);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidateUtc))
      .map(({ type, value }) => [type, value]));
    const representedUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    const adjustment = expectedUtc - representedUtc;
    if (adjustment === 0) break;
    candidateUtc += adjustment;
  }

  const result = new Date(candidateUtc);
  const represented = Object.fromEntries(formatter.formatToParts(result)
    .map(({ type, value }) => [type, value]));
  if (
    `${represented.year}-${represented.month}-${represented.day}` !== dateKey ||
    Number(represented.hour) !== hour ||
    Number(represented.minute) !== minute
  ) {
    throw new RangeError('Local date and time do not exist in the configured time zone');
  }
  return result;
}

export function getMonthDateKeys(year: number, month: number): string[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: lastDay }, (_, index) =>
    `${year}-${String(month).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`,
  );
}

export function isFirstSaturday(dateKey: string): boolean {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 6 && day <= 7;
}

export function isWorkingDate(
  dateKey: string,
  policy: Pick<AttendancePolicy, 'weeklyOffDays' | 'firstSaturdayOff'>,
  holidayDateKeys: ReadonlySet<string>,
): boolean {
  if (holidayDateKeys.has(dateKey)) return false;
  const [year, month, day] = dateKey.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day))
    .toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  if (policy.weeklyOffDays.includes(weekday)) return false;
  return !(policy.firstSaturdayOff && isFirstSaturday(dateKey));
}

function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60_000));
}

function overlapAfter(start: Date, end: Date, cutoff: Date): number {
  return minutesBetween(start < cutoff ? cutoff : start, end);
}

export function calculateDailyAttendance(
  sessions: AttendanceSessionValue[],
  dateKey: string,
  now: Date,
  timeZone: string,
  policy: AttendancePolicy,
): DailyAttendanceMetrics {
  const ordered = [...sessions].sort((a, b) => a.checkIn.getTime() - b.checkIn.getTime());
  const firstCheckIn = ordered[0]?.checkIn ?? null;
  const isOngoing = ordered.some((session) => session.checkOut === null);
  const lastCheckOut = isOngoing
    ? null
    : ordered.reduce<Date | null>((latest, session) => {
      if (!session.checkOut) return latest;
      return !latest || session.checkOut > latest ? session.checkOut : latest;
    }, null);

  const completedRawMinutes = ordered.reduce((total, session) =>
    total + (session.checkOut ? minutesBetween(session.checkIn, session.checkOut) : 0), 0);
  const ongoingMinutes = ordered.reduce((total, session) =>
    total + (session.checkOut ? 0 : minutesBetween(session.checkIn, now)), 0);
  const workingMinutes = Math.max(
    0,
    completedRawMinutes + ongoingMinutes - (isOngoing ? 0 : policy.breakDeductionMinutes),
  );
  const completedWorkingMinutes = isOngoing
    ? completedRawMinutes
    : workingMinutes;

  const shiftStart = localDateTimeToUtc(dateKey, policy.officeStartTime, timeZone);
  const shiftEnd = localDateTimeToUtc(dateKey, policy.officeEndTime, timeZone);
  const lateMinutes = firstCheckIn
    ? minutesBetween(shiftStart, firstCheckIn)
    : 0;
  const earlyDepartureMinutes = policy.trackEarlyDeparture && lastCheckOut
    ? minutesBetween(lastCheckOut, shiftEnd)
    : 0;
  const overtimeMinutes = ordered.reduce((total, session) => {
    const end = session.checkOut ?? now;
    if (policy.overtimeMode === 'after_expected_hours') return total;
    return total + overlapAfter(session.checkIn, end, shiftEnd);
  }, 0) + (policy.overtimeMode === 'after_expected_hours'
    ? Math.max(0, workingMinutes - policy.fullDayMinimumMinutes)
    : 0);

  let status = 'absent';
  if (firstCheckIn) {
    if (workingMinutes < policy.halfDayMinimumMinutes && !isOngoing) {
      status = policy.belowHalfDayStatus;
    } else if (workingMinutes < policy.fullDayMinimumMinutes && !isOngoing) {
      status = 'half_day';
    } else if (lateMinutes === 0) {
      status = 'on_time';
    } else if (lateMinutes <= policy.gracePeriodMinutes) {
      status = 'slightly_late';
    } else {
      status = 'late';
    }
  }

  // Hard rule: any punch-in after the configured org-local cutoff marks the
  // day as a half day, regardless of how long the employee ends up working.
  const cutoffTime = policy.halfDayCutoffTime || HALF_DAY_CHECK_IN_CUTOFF;
  const checkInCutoff = localDateTimeToUtc(dateKey, cutoffTime, timeZone);
  const checkInAfterCutoff = !!firstCheckIn && firstCheckIn.getTime() > checkInCutoff.getTime();
  if (checkInAfterCutoff) status = 'half_day';

  return {
    firstCheckIn,
    lastCheckOut,
    workingMinutes,
    completedWorkingMinutes,
    ongoingMinutes,
    lateMinutes,
    earlyDepartureMinutes,
    overtimeMinutes,
    status,
    isHalfDay: status === 'half_day',
    isOngoing,
    checkInAfterCutoff,
  };
}

export type LiveAttendanceStatus = 'working' | 'checked_out' | 'not_punched_in';

/**
 * Real-time presence for the current day, independent of the payroll status:
 * a short completed session can still be `absent` under the half-day policy,
 * but the employee has punched in today and must show as present.
 */
export function liveAttendanceStatus(
  metrics: Pick<DailyAttendanceMetrics, 'firstCheckIn' | 'isOngoing'>,
): LiveAttendanceStatus {
  if (metrics.isOngoing) return 'working';
  return metrics.firstCheckIn ? 'checked_out' : 'not_punched_in';
}

export function isLateArrival(
  metrics: Pick<DailyAttendanceMetrics, 'lateMinutes'> & Partial<Pick<DailyAttendanceMetrics, 'checkInAfterCutoff'>>,
  policy: Pick<AttendancePolicy, 'gracePeriodMinutes'>,
): boolean {
  return metrics.lateMinutes > policy.gracePeriodMinutes || metrics.checkInAfterCutoff === true;
}

/**
 * Close time for a session left open on a previous local day: the configured
 * shift end of that day, or one minute after check-in when the employee punched
 * in after the shift ended (never spilling past that day's local midnight).
 */
export function staleSessionCloseTime(
  checkIn: Date,
  timeZone: string,
  policy: Pick<AttendancePolicy, 'officeEndTime'>,
): Date {
  const dateKey = getLocalDateKey(checkIn, timeZone);
  const shiftEnd = localDateTimeToUtc(dateKey, policy.officeEndTime, timeZone);
  if (checkIn < shiftEnd) return shiftEnd;
  const next = new Date(`${dateKey}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const dayEnd = localDateTimeToUtc(next.toISOString().slice(0, 10), '00:00', timeZone);
  return new Date(Math.min(checkIn.getTime() + 60_000, dayEnd.getTime() - 1000));
}

export const ADMIN_ATTENDANCE_STATUSES = ['present', 'absent', 'half_day', 'on_leave', 'late'] as const;
export type AdminAttendanceStatus = typeof ADMIN_ATTENDANCE_STATUSES[number];

export function isAdminAttendanceStatus(value: unknown): value is AdminAttendanceStatus {
  return typeof value === 'string' && (ADMIN_ATTENDANCE_STATUSES as readonly string[]).includes(value);
}

/**
 * Single status shown in the admin panel: an admin override always wins; an
 * open session is `working`; today's punches are present/late (the half-day
 * rules only apply once the day is over); otherwise leave / absent / off.
 */
export function displayAttendanceStatus(input: {
  override: string | null | undefined;
  metrics: Pick<DailyAttendanceMetrics, 'firstCheckIn' | 'isOngoing' | 'lateMinutes' | 'status'> & Partial<Pick<DailyAttendanceMetrics, 'checkInAfterCutoff'>>;
  policy: Pick<AttendancePolicy, 'gracePeriodMinutes'>;
  isToday: boolean;
  onLeave: boolean;
  workingDay: boolean;
}): string {
  const { override, metrics, policy, isToday, onLeave, workingDay } = input;
  if (override) return override;
  // Punch-in after the 11:00 cutoff shows as Half Day even while the session runs.
  if (metrics.checkInAfterCutoff) return 'half_day';
  if (metrics.isOngoing) return 'working';
  if (metrics.firstCheckIn) {
    if (isToday) return isLateArrival(metrics, policy) ? 'late' : 'present';
    if (metrics.status === 'late' || metrics.status === 'half_day' || metrics.status === 'absent') return metrics.status;
    return 'present';
  }
  if (onLeave) return 'on_leave';
  return workingDay ? 'absent' : 'off';
}

export function halfDayDeductionEquivalent(halfDayCount: number, halfDaysPerDeduction: number): number {
  if (halfDaysPerDeduction <= 0) throw new RangeError('Half-day conversion must be positive');
  return halfDayCount / halfDaysPerDeduction;
}
