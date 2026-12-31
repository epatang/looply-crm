import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  InternalServerErrorException,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'fs';
import { extname, join, resolve, sep } from 'path';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { HR_ROLES, MANAGER_ROLES, PRIVILEGED_ROLES, hasAnyRole, RolesGuard } from '../common/roles';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  calculateDailyAttendance,
  displayAttendanceStatus,
  getLocalDateKey,
  getMonthDateKeys,
  halfDayDeductionEquivalent,
  isAdminAttendanceStatus,
  isLateArrival,
  isWorkingDate,
  liveAttendanceStatus,
  localDateTimeToUtc,
  staleSessionCloseTime,
  type AttendancePolicy,
  type AttendanceSessionValue,
} from './attendance.utils';

const AUTO_CLOSED_NOTE = 'Auto-closed (missed punch-out)';
const PRESENT_OVERRIDES = new Set(['present', 'late', 'half_day']);

const ATTENDANCE_DIR = join(process.cwd(), 'private', 'attendance');
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PHOTO_TYPES = {
  jpeg: { mime: 'image/jpeg', matches: (data: Buffer) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
  png: { mime: 'image/png', matches: (data: Buffer) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  webp: { mime: 'image/webp', matches: (data: Buffer) => data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' },
} as const;

type PhotoFile = { buffer: Buffer; size: number } | undefined;

function isValidMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === dateKey;
}

function parseDate(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new BadRequestException(`${label} must be a valid ISO date`);
  }
  return new Date(value);
}

function parseLocalTime(dateKey: string, value: unknown, timeZone: string, label: string): Date {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new BadRequestException(`${label} must use HH:mm format.`);
  }
  try {
    return localDateTimeToUtc(dateKey, value, timeZone);
  } catch {
    throw new BadRequestException(`${label} is not a valid local time in the organization time zone.`);
  }
}

function normalizeSettings(settings: any): AttendancePolicy {
  return {
    officeStartTime: settings.officeStartTime,
    officeEndTime: settings.officeEndTime,
    halfDayCutoffTime: settings.halfDayCutoffTime,
    gracePeriodMinutes: settings.gracePeriodMinutes,
    breakDeductionMinutes: settings.breakDeductionMinutes,
    fullDayMinimumMinutes: settings.fullDayMinimumMinutes,
    halfDayMinimumMinutes: settings.halfDayMinimumMinutes,
    halfDaysPerDeduction: settings.halfDaysPerDeduction,
    weeklyOffDays: settings.weeklyOffDays,
    firstSaturdayOff: settings.firstSaturdayOff,
    belowHalfDayStatus: settings.belowHalfDayStatus,
    overtimeMode: settings.overtimeMode,
    trackEarlyDeparture: settings.trackEarlyDeparture,
  };
}

const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class AttendanceService {
  /** Short-lived WebAuthn challenges keyed by `${kind}:${userId}` (single-instance API). */
  private readonly webauthnChallenges = new Map<string, { challenge: string; expiresAt: number }>();
  /** `${organizationId}:${dateKey}` pairs already recalculated against the current policy. */
  private readonly recalcedDays = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    mkdirSync(ATTENDANCE_DIR, { recursive: true });
  }

  /** Relying-party config derived from the deployed frontend origin (HTTPS in prod). */
  private webauthnConfig() {
    const raw = (process.env.WEBAUTHN_ORIGIN || (process.env.CORS_ORIGINS || '').split(',')[0] || 'http://localhost:3000').trim();
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return { origin: url.origin, rpID: url.hostname, rpName: 'Looply CRM' };
  }

  private storeChallenge(key: string, challenge: string) {
    const now = Date.now();
    for (const [existingKey, entry] of this.webauthnChallenges) {
      if (entry.expiresAt < now) this.webauthnChallenges.delete(existingKey);
    }
    this.webauthnChallenges.set(key, { challenge, expiresAt: now + WEBAUTHN_CHALLENGE_TTL_MS });
  }

  private takeChallenge(key: string): string | null {
    const entry = this.webauthnChallenges.get(key);
    this.webauthnChallenges.delete(key);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.challenge;
  }

  /**
   * Users the caller may see team attendance for: HR/Admin → null (everyone),
   * managers → members of their department(s) plus departments they head,
   * employees → just themselves.
   */
  private async scopeUserIds(organizationId: string, user: any): Promise<string[] | null> {
    if (hasAnyRole(user, HR_ROLES)) return null;
    if (!hasAnyRole(user, MANAGER_ROLES)) return [user.id];
    const me = await this.prisma.user.findFirst({
      where: { id: user.id, organizationId },
      select: { departmentId: true },
    });
    const departmentIds = new Set<string>();
    if (me?.departmentId) departmentIds.add(me.departmentId);
    const headed = await this.prisma.department.findMany({
      where: { organizationId, headId: user.id },
      select: { id: true },
    });
    headed.forEach((department) => departmentIds.add(department.id));
    if (!departmentIds.size) return [user.id];
    const members = await this.prisma.user.findMany({
      where: { organizationId, isActive: true, departmentId: { in: [...departmentIds] } },
      select: { id: true },
    });
    return [...new Set([...members.map((member) => member.id), user.id])];
  }

  private async context(organizationId: string) {
    const [organizationSettings, existingAttendanceSettings] = await Promise.all([
      this.prisma.organizationSettings.findUnique({
        where: { organizationId },
        select: { timezone: true },
      }),
      this.prisma.attendanceSettings.findUnique({ where: { organizationId } }),
    ]);
    let attendanceSettings = existingAttendanceSettings;
    if (!attendanceSettings) {
      try {
        attendanceSettings = await this.prisma.attendanceSettings.create({ data: { organizationId } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        attendanceSettings = await this.prisma.attendanceSettings.findUnique({ where: { organizationId } });
        if (!attendanceSettings) throw error;
      }
    }
    const timeZone = organizationSettings?.timezone || 'Asia/Kolkata';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
    } catch {
      throw new InternalServerErrorException(
        'The organization time zone is invalid. Update it in organization settings before using attendance.',
      );
    }
    return { timeZone, settings: normalizeSettings(attendanceSettings) };
  }

  private bounds(dateKey: string, timeZone: string) {
    const nextDate = new Date(`${dateKey}T00:00:00.000Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const nextDateKey = nextDate.toISOString().slice(0, 10);
    return {
      start: localDateTimeToUtc(dateKey, '00:00', timeZone),
      end: localDateTimeToUtc(nextDateKey, '00:00', timeZone),
    };
  }

  private async findOrCreateRecord(userId: string, organizationId: string, dateKey: string, timeZone: string) {
    const { start, end } = this.bounds(dateKey, timeZone);
    const existing = await this.prisma.attendanceRecord.findFirst({
      where: { userId, date: { gte: start, lt: end }, user: { organizationId } },
      include: { sessions: { orderBy: { checkIn: 'asc' } } },
    });
    if (existing) {
      if (existing.sessions.length === 0 && existing.checkIn) {
        const legacySession = await this.prisma.attendanceSession.create({
          data: {
            organizationId,
            recordId: existing.id,
            userId,
            checkIn: existing.checkIn,
            checkOut: existing.checkOut,
            source: 'manual',
          },
        });
        existing.sessions.push(legacySession);
      }
      return existing;
    }
    return this.prisma.attendanceRecord.create({
      data: { userId, date: start, status: 'absent' },
      include: { sessions: true },
    });
  }

  private savePhoto(organizationId: string, file: PhotoFile): string {
    if (!file?.buffer?.length) throw new BadRequestException('A camera photo is required to record attendance.');
    if (file.size > MAX_PHOTO_BYTES || file.buffer.length > MAX_PHOTO_BYTES) {
      throw new BadRequestException('Attendance photos must be 5 MB or smaller.');
    }
    const format = Object.entries(PHOTO_TYPES).find(([, candidate]) => candidate.matches(file.buffer));
    if (!format) throw new BadRequestException('Unsupported photo. Use a JPEG, PNG, or WebP camera image.');
    const [extension] = format;
    if (!/^[\w-]{1,64}$/.test(organizationId)) throw new BadRequestException('Invalid organization');
    const directory = join(ATTENDANCE_DIR, organizationId);
    mkdirSync(directory, { recursive: true });
    const fileName = `${randomUUID()}.${extension}`;
    const temporaryPath = join(directory, `${fileName}.tmp`);
    const finalPath = join(directory, fileName);
    writeFileSync(temporaryPath, file.buffer, { flag: 'wx' });
    renameSync(temporaryPath, finalPath);
    return `${organizationId}/${fileName}`;
  }

  private async removePhoto(key: string) {
    const path = resolve(ATTENDANCE_DIR, key);
    const root = resolve(ATTENDANCE_DIR) + sep;
    if (path.startsWith(root) && existsSync(path)) {
      const { unlink } = await import('fs/promises');
      await unlink(path);
    }
  }

  private photoUrl(sessionId: string, type: 'check-in' | 'check-out', key: string | null) {
    return key ? `/attendance/photos/${sessionId}/${type}` : null;
  }

  private async updateRecordMetrics(
    recordId: string,
    dateKey: string,
    timeZone: string,
    settings: AttendancePolicy,
    sessions?: AttendanceSessionValue[],
  ) {
    const values = sessions ?? await this.prisma.attendanceSession.findMany({
      where: { recordId },
      orderBy: { checkIn: 'asc' },
      select: { checkIn: true, checkOut: true },
    });
    const now = new Date();
    const metrics = calculateDailyAttendance(values, dateKey, now, timeZone, settings);
    const allSessionsClosed = values.length > 0 && values.every((session) => session.checkOut !== null);
    return this.prisma.attendanceRecord.update({
      where: { id: recordId },
      data: {
        checkIn: metrics.firstCheckIn,
        checkOut: allSessionsClosed ? metrics.lastCheckOut : null,
        totalHours: allSessionsClosed
          ? new Prisma.Decimal((metrics.workingMinutes / 60).toFixed(2))
          : null,
        status: metrics.status,
        lateMinutes: metrics.lateMinutes,
        earlyDepartureMinutes: metrics.earlyDepartureMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        halfDay: metrics.isHalfDay,
      },
    });
  }

  /**
   * Re-writes today's stored record metrics once per org-local day so policy
   * changes (e.g. the 11:00 AM half-day cutoff) apply to punches that were
   * recorded under an older rule without waiting for the next check-in/out.
   */
  private async recalcTodayRecords(organizationId: string, timeZone: string, settings: AttendancePolicy) {
    const todayKey = getLocalDateKey(new Date(), timeZone);
    const guardKey = `${organizationId}:${todayKey}`;
    if (this.recalcedDays.has(guardKey)) return;
    this.recalcedDays.add(guardKey);
    const { start, end } = this.bounds(todayKey, timeZone);
    const records = await this.prisma.attendanceRecord.findMany({
      where: { user: { organizationId }, date: { gte: start, lt: end } },
      include: { sessions: { orderBy: { checkIn: 'asc' }, select: { checkIn: true, checkOut: true } } },
    });
    for (const record of records) {
      await this.updateRecordMetrics(
        record.id,
        todayKey,
        timeZone,
        settings,
        record.sessions.map((session) => ({ checkIn: session.checkIn, checkOut: session.checkOut })),
      );
    }
  }

  /**
   * Close every session still open from a previous local (IST) day. The database
   * allows only one open session per user, so a forgotten punch-out would
   * otherwise block every future punch-in with "already have an open session".
   */
  private async closeStaleSessions(
    organizationId: string,
    timeZone: string,
    settings: AttendancePolicy,
    userId?: string,
  ) {
    const todayStart = this.bounds(getLocalDateKey(new Date(), timeZone), timeZone).start;
    const stale = await this.prisma.attendanceSession.findMany({
      where: { organizationId, checkOut: null, checkIn: { lt: todayStart }, ...(userId ? { userId } : {}) },
      select: { id: true, recordId: true, userId: true, checkIn: true, record: { select: { date: true, notes: true } } },
    });
    for (const session of stale) {
      const closeAt = staleSessionCloseTime(session.checkIn, timeZone, settings);
      const closed = await this.prisma.attendanceSession.updateMany({
        where: { id: session.id, checkOut: null },
        data: { checkOut: closeAt, source: 'auto_closed' },
      });
      if (closed.count !== 1) continue;
      const notes = session.record.notes ?? '';
      if (!notes.includes(AUTO_CLOSED_NOTE)) {
        await this.prisma.attendanceRecord.update({
          where: { id: session.recordId },
          data: { notes: notes ? `${notes}\n${AUTO_CLOSED_NOTE}` : AUTO_CLOSED_NOTE },
        });
      }
      await this.updateRecordMetrics(session.recordId, getLocalDateKey(session.record.date, timeZone), timeZone, settings);
      await this.audit(organizationId, session.userId, 'attendance.auto_closed', session.recordId, {
        sessionId: session.id,
        checkIn: session.checkIn.toISOString(),
        checkOut: closeAt.toISOString(),
      });
    }
    return stale.length;
  }

  async today(user: any) {
    const { timeZone, settings } = await this.context(user.organizationId);
    await this.closeStaleSessions(user.organizationId, timeZone, settings, user.id);
    await this.recalcTodayRecords(user.organizationId, timeZone, settings);
    const now = new Date();
    const dateKey = getLocalDateKey(now, timeZone);
    const { start, end } = this.bounds(dateKey, timeZone);
    const weekStart = new Date(`${dateKey}T00:00:00.000Z`);
    weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
    const weekStartKey = weekStart.toISOString().slice(0, 10);
    const weekEnd = new Date(weekStart);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
    const weekEndKey = weekEnd.toISOString().slice(0, 10);
    const weekStartInstant = localDateTimeToUtc(weekStartKey, '00:00', timeZone);
    const weekEndInstant = localDateTimeToUtc(weekEndKey, '00:00', timeZone);
    const [record, report, weeklyRecords, profile] = await Promise.all([
      this.prisma.attendanceRecord.findFirst({
        where: { userId: user.id, date: { gte: start, lt: end } },
        include: { sessions: { orderBy: { checkIn: 'asc' } } },
      }),
      this.getMonthlyReport(user.organizationId, user.id, dateKey.slice(0, 7), timeZone, settings, true),
      this.prisma.attendanceRecord.findMany({
        where: {
          userId: user.id,
          user: { organizationId: user.organizationId },
          date: { gte: weekStartInstant, lt: weekEndInstant },
        },
        include: { sessions: { orderBy: { checkIn: 'asc' } } },
      }),
      this.prisma.employeeProfile.findUnique({
        where: { userId: user.id },
        select: { leaveBalance: true },
      }),
    ]);
    const weeklyMinutes = weeklyRecords.reduce((sum, item) => {
      const itemDate = getLocalDateKey(item.date, timeZone);
      return sum + calculateDailyAttendance(
        this.sessionsForRecord(item), itemDate, now, timeZone, settings,
      ).workingMinutes;
    }, 0);
    const metrics = calculateDailyAttendance(
      record ? this.sessionsForRecord(record) : [],
      dateKey,
      now,
      timeZone,
      settings,
    );
    const todaySessions = record ? this.sessionsForRecord(record) : [];
    const activeSession = (record?.sessions ?? []).find((session: any) => !session.checkOut) ?? null;
    const completedSecondsToday = todaySessions.reduce((sum, session) => sum + (session.checkOut
      ? Math.max(0, Math.floor((session.checkOut.getTime() - session.checkIn.getTime()) / 1000))
      : 0), 0);
    return {
      date: dateKey,
      timeZone,
      hasOpenSession: !!activeSession,
      activeSessionId: activeSession?.id ?? null,
      activePunchInAt: activeSession?.checkIn ?? null,
      completedSecondsToday,
      settings: {
        officeStartTime: settings.officeStartTime,
        officeEndTime: settings.officeEndTime,
        halfDayCutoffTime: settings.halfDayCutoffTime,
        gracePeriodMinutes: settings.gracePeriodMinutes,
        breakDeductionMinutes: settings.breakDeductionMinutes,
      },
      record: record ? this.serializeRecord(record) : null,
      sessions: (record ? this.serializeRecord(record).sessions : []),
      metrics,
      liveStatus: liveAttendanceStatus(metrics),
      weeklyMinutes,
      monthly: report[0] ?? null,
      leaveBalance: profile?.leaveBalance ?? null,
    };
  }

  /** Current state plus a notice, used when a punch request no longer matches the server state. */
  private async syncedToday(user: any, notice: 'already_punched_in' | 'already_punched_out') {
    return {
      ...(await this.today(user)),
      notice,
      message: notice === 'already_punched_in'
        ? 'You are already punched in. Your active session is still running.'
        : 'You are already punched out. Punch in to start a new session.',
    };
  }

  /** Real-time admin/HR alert on every punch — chime + toast via notification:new. */
  private async notifyPunch(user: any, kind: 'in' | 'out', timeZone: string) {
    try {
      const roleNames = [...new Set([...HR_ROLES, ...MANAGER_ROLES])];
      const recipients = (await this.notifications.userIdsWithRoles(user.organizationId, roleNames))
        .filter((id) => id !== user.id);
      if (!recipients.length) return;
      const who = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email || 'An employee';
      const method = kind === 'in' ? 'punch-in' : 'punch-out';
      const time = new Intl.DateTimeFormat('en-IN', {
        timeZone, hour: '2-digit', minute: '2-digit', hour12: true,
      }).format(new Date());
      await this.notifications.notifyMany(
        recipients,
        'attendance_punch',
        `${who} ${method === 'punch-in' ? 'punched in' : 'punched out'}`,
        `${who} ${method} at ${time}.`,
        '/attendance',
      );
    } catch {
      // Notification delivery must never block or fail a punch.
    }
  }

  async checkIn(user: any, file: PhotoFile, verificationMethod?: 'BIOMETRIC_FINGERPRINT' | null) {
    const biometric = verificationMethod === 'BIOMETRIC_FINGERPRINT';
    const { timeZone, settings } = await this.context(user.organizationId);
    await this.closeStaleSessions(user.organizationId, timeZone, settings, user.id);
    const existingOpen = await this.prisma.attendanceSession.findFirst({
      where: { userId: user.id, checkOut: null },
      select: { id: true },
    });
    if (existingOpen) return this.syncedToday(user, 'already_punched_in');
    const now = new Date();
    const dateKey = getLocalDateKey(now, timeZone);
    const photoKey = biometric ? null : this.savePhoto(user.organizationId, file);
    let attached = false;
    try {
      const record = await this.findOrCreateRecord(user.id, user.organizationId, dateKey, timeZone);
      if (record.sessions.some((session) => !session.checkOut)) {
        if (photoKey) await this.removePhoto(photoKey);
        return this.syncedToday(user, 'already_punched_in');
      }
      const session = await this.prisma.attendanceSession.create({
        data: {
          organizationId: user.organizationId,
          recordId: record.id,
          userId: user.id,
          checkIn: now,
          checkInPhotoKey: photoKey,
          ...(biometric ? { verificationMethod: 'BIOMETRIC_FINGERPRINT' } : {}),
        },
      });
      attached = true;
      await this.updateRecordMetrics(record.id, dateKey, timeZone, settings);
      await this.audit(user.organizationId, user.id, 'attendance.check_in', record.id, {
        sessionId: session.id,
        checkIn: now.toISOString(),
        verificationMethod: biometric ? 'BIOMETRIC_FINGERPRINT' : 'CAMERA_BLINK',
      });
      void this.notifyPunch(user, 'in', timeZone);
      return this.today(user);
    } catch (error) {
      if (!attached && photoKey) await this.removePhoto(photoKey);
      // Lost a race with another punch-in (one open session per user is enforced in the DB).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.syncedToday(user, 'already_punched_in');
      }
      throw error;
    }
  }

  async checkOut(user: any, file: PhotoFile) {
    const { timeZone, settings } = await this.context(user.organizationId);
    await this.closeStaleSessions(user.organizationId, timeZone, settings, user.id);
    const now = new Date();
    const openSession = await this.prisma.attendanceSession.findFirst({
      where: { userId: user.id, organizationId: user.organizationId, checkOut: null },
      orderBy: { checkIn: 'desc' },
      select: { id: true, recordId: true, record: { select: { date: true } } },
    });
    if (!openSession) return this.syncedToday(user, 'already_punched_out');
    const dateKey = getLocalDateKey(openSession.record.date, timeZone);
    const photoKey = this.savePhoto(user.organizationId, file);
    let attached = false;
    try {
      const updated = await this.prisma.attendanceSession.updateMany({
        where: { id: openSession.id, checkOut: null },
        data: { checkOut: now, checkOutPhotoKey: photoKey },
      });
      if (updated.count !== 1) {
        await this.removePhoto(photoKey);
        return this.syncedToday(user, 'already_punched_out');
      }
      attached = true;
      await this.updateRecordMetrics(openSession.recordId, dateKey, timeZone, settings);
      await this.audit(user.organizationId, user.id, 'attendance.check_out', openSession.recordId, {
        sessionId: openSession.id,
        checkOut: now.toISOString(),
      });
      void this.notifyPunch(user, 'out', timeZone);
      return this.today(user);
    } catch (error) {
      if (!attached) await this.removePhoto(photoKey);
      throw error;
    }
  }

  async webauthnStatus(user: any) {
    const count = await this.prisma.webAuthnCredential.count({ where: { userId: user.id } });
    return { registered: count > 0, count };
  }

  async webauthnRegisterOptions(user: any) {
    const { rpID, rpName } = this.webauthnConfig();
    const existing = await this.prisma.webAuthnCredential.findMany({
      where: { userId: user.id },
      select: { credentialId: true, transports: true },
    });
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: user.email,
      userDisplayName: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email,
      userID: new TextEncoder().encode(user.id),
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      excludeCredentials: existing.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports as never,
      })),
      supportedAlgorithmIDs: [-7, -257],
    });
    this.storeChallenge(`reg:${user.id}`, options.challenge);
    return options;
  }

  async webauthnRegister(user: any, body: any) {
    const { origin, rpID } = this.webauthnConfig();
    const challenge = this.takeChallenge(`reg:${user.id}`);
    if (!challenge) throw new BadRequestException('Registration session expired. Please try again.');
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body?.response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
      });
    } catch {
      throw new BadRequestException('Fingerprint registration could not be verified. Please try again.');
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException('Fingerprint registration failed. Please try again.');
    }
    const { credential } = verification.registrationInfo;
    const publicKey = Buffer.from(credential.publicKey).toString('base64url');
    const transports = (credential.transports ?? []) as string[];
    const counter = Number(credential.counter ?? 0);
    const deviceName = typeof body?.deviceName === 'string' ? body.deviceName.trim().slice(0, 80) || null : null;
    await this.prisma.webAuthnCredential.upsert({
      where: { credentialId: credential.id },
      create: {
        userId: user.id,
        credentialId: credential.id,
        publicKey,
        counter: BigInt(counter),
        transports,
        deviceName,
      },
      update: {
        userId: user.id,
        publicKey,
        counter: BigInt(counter),
        transports,
        lastUsedAt: new Date(),
        ...(deviceName ? { deviceName } : {}),
      },
    });
    await this.audit(user.organizationId, user.id, 'attendance.webauthn_registered', user.id, {
      credentialId: credential.id,
      deviceName,
    });
    return this.webauthnStatus(user);
  }

  async webauthnAuthOptions(user: any) {
    const credentials = await this.prisma.webAuthnCredential.findMany({ where: { userId: user.id } });
    if (!credentials.length) {
      throw new BadRequestException('No fingerprint is registered for this account yet.');
    }
    const { rpID } = this.webauthnConfig();
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: credentials.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports as never,
      })),
    });
    this.storeChallenge(`auth:${user.id}`, options.challenge);
    return options;
  }

  async webauthnCheckIn(user: any, body: any) {
    const challenge = this.takeChallenge(`auth:${user.id}`);
    if (!challenge) throw new BadRequestException('Verification session expired. Please try again.');
    const responseId = typeof body?.response?.id === 'string' ? body.response.id : null;
    const stored = await this.prisma.webAuthnCredential.findFirst({
      where: {
        userId: user.id,
        ...(responseId ? { credentialId: responseId } : {}),
      },
    });
    if (!stored) throw new BadRequestException('No registered fingerprint found for this account.');
    const { origin, rpID } = this.webauthnConfig();
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: body?.response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: stored.credentialId,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
          counter: Number(stored.counter),
          transports: stored.transports as never,
        },
      });
    } catch {
      throw new BadRequestException('Fingerprint verification failed. Please try again.');
    }
    if (!verification.verified) {
      throw new BadRequestException('Fingerprint verification failed. Please try again.');
    }
    await this.prisma.webAuthnCredential.update({
      where: { id: stored.id },
      data: { counter: BigInt(verification.authenticationInfo.newCounter), lastUsedAt: new Date() },
    });
    return this.checkIn(user, undefined, 'BIOMETRIC_FINGERPRINT');
  }

  private serializeSession(session: any) {
    return {
      id: session.id,
      checkIn: session.checkIn,
      checkOut: session.checkOut,
      checkInPhotoUrl: this.photoUrl(session.id, 'check-in', session.checkInPhotoKey),
      checkOutPhotoUrl: this.photoUrl(session.id, 'check-out', session.checkOutPhotoKey),
      source: session.source,
      verificationMethod: session.verificationMethod ?? null,
    };
  }

  private serializeRecord(record: any) {
    const sessions = record.sessions?.length
      ? record.sessions
      : record.checkIn
        ? [{
          id: record.id,
          checkIn: record.checkIn,
          checkOut: record.checkOut,
          checkInPhotoKey: null,
          checkOutPhotoKey: null,
          source: 'manual',
        }]
        : [];
    return {
      ...record,
      status: record.statusOverride ?? record.status,
      computedStatus: record.status,
      totalHours: record.totalHours?.toNumber?.() ?? record.totalHours,
      sessions: sessions.map((session: any) => this.serializeSession(session)),
    };
  }

  private sessionsForRecord(record: any): AttendanceSessionValue[] {
    if (record.sessions?.length) return record.sessions as AttendanceSessionValue[];
    return record.checkIn ? [{ checkIn: record.checkIn, checkOut: record.checkOut }] : [];
  }

  async photo(user: any, sessionId: string, type: string) {
    if (type !== 'check-in' && type !== 'check-out') throw new NotFoundException('Attendance photo not found.');
    const session = await this.prisma.attendanceSession.findFirst({
      where: { id: sessionId, organizationId: user.organizationId },
      select: { userId: true, checkInPhotoKey: true, checkOutPhotoKey: true },
    });
    if (!session) throw new NotFoundException('Attendance photo not found.');
    if (session.userId !== user.id && !hasAnyRole(user, HR_ROLES)) {
      throw new ForbiddenException('You do not have permission to view this attendance photo.');
    }
    const key = type === 'check-in' ? session.checkInPhotoKey : session.checkOutPhotoKey;
    if (!key) throw new NotFoundException('Attendance photo not found.');
    const path = resolve(ATTENDANCE_DIR, key);
    const root = resolve(ATTENDANCE_DIR) + sep;
    if (!path.startsWith(root) || !existsSync(path)) throw new NotFoundException('Attendance photo not found.');
    const extension = extname(path).slice(1) as keyof typeof PHOTO_TYPES;
    const mimeType = PHOTO_TYPES[extension]?.mime;
    if (!mimeType) throw new NotFoundException('Attendance photo not found.');
    return { path, mimeType };
  }

  async list(user: any, query: any) {
    const scopeIds = await this.scopeUserIds(user.organizationId, user);
    const isHr = scopeIds === null;
    const canBrowseTeam = isHr || scopeIds.length > 1;
    if (!isHr && query.userId && !scopeIds.includes(query.userId)) {
      throw new ForbiddenException('You may only view your own attendance records.');
    }
    const { timeZone, settings } = await this.context(user.organizationId);
    await this.recalcTodayRecords(user.organizationId, timeZone, settings);
    const where: Prisma.AttendanceRecordWhereInput = {
      user: { organizationId: user.organizationId },
    };
    if (query.userId) where.userId = query.userId;
    else if (!isHr) where.userId = scopeIds.length === 1 ? user.id : { in: scopeIds };
    else if (query.mine === 'true') where.userId = user.id;
    if (query.date) {
      const dateKey = String(query.date);
      if (!isValidDateKey(dateKey)) throw new BadRequestException('date must use a valid YYYY-MM-DD date.');
      const bounds = this.bounds(dateKey, timeZone);
      where.date = { gte: bounds.start, lt: bounds.end };
    } else if (query.month) {
      if (!isValidMonth(String(query.month))) throw new BadRequestException('month must use YYYY-MM format.');
      const [year, month] = String(query.month).split('-').map(Number);
      const startKey = `${query.month}-01`;
      const nextMonth = new Date(Date.UTC(year, month, 1));
      const endKey = nextMonth.toISOString().slice(0, 10);
      where.date = {
        gte: localDateTimeToUtc(startKey, '00:00', timeZone),
        lt: localDateTimeToUtc(endKey, '00:00', timeZone),
      };
    }
    if (query.status) {
      const status = String(query.status);
      where.OR = [{ statusOverride: status }, { statusOverride: null, status }];
    }
    if (query.search && canBrowseTeam) {
      const search = String(query.search).trim().slice(0, 100);
      if (search) where.user = {
        organizationId: user.organizationId,
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      };
    }
    const take = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 60));
    return (await this.prisma.attendanceRecord.findMany({
      where,
      include: {
        user: { select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } } },
        sessions: { orderBy: { checkIn: 'asc' } },
      },
      orderBy: { date: 'desc' },
      take,
    })).map((record) => this.serializeRecord(record));
  }

  private async holidayKeys(organizationId: string, timeZone: string, startDate: string, endDate: string) {
    const start = localDateTimeToUtc(startDate, '00:00', timeZone);
    const end = localDateTimeToUtc(endDate, '00:00', timeZone);
    const holidays = await this.prisma.holiday.findMany({
      where: { organizationId, date: { gte: start, lt: end } },
      select: { date: true },
    });
    return new Set(holidays.map(({ date }) => getLocalDateKey(date, timeZone)));
  }

  private async getMonthlyReport(
    organizationId: string,
    userId: string | undefined,
    month: string,
    timeZone: string,
    settings: AttendancePolicy,
    includeToday: boolean,
    userIds?: string[],
  ) {
    if (!isValidMonth(month)) throw new BadRequestException('month must use YYYY-MM format.');
    const [year, monthNumber] = month.split('-').map(Number);
    const allDates = getMonthDateKeys(year, monthNumber);
    const todayKey = getLocalDateKey(new Date(), timeZone);
    const currentMonthKey = todayKey.slice(0, 7);
    const dates = month < todayKey.slice(0, 7)
      ? allDates
      : month === currentMonthKey
        ? allDates.filter((date) => date < todayKey || (includeToday && date === todayKey))
        : [];
    const startKey = allDates[0];
    const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
    const [users, records, holidays, leaves] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          organizationId, isActive: true,
          ...(userId ? { id: userId } : userIds ? { id: { in: userIds } } : {}),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          department: { select: { name: true } },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          user: { organizationId, isActive: true },
          ...(userId ? { userId } : userIds ? { userId: { in: userIds } } : {}),
          date: {
            gte: localDateTimeToUtc(startKey, '00:00', timeZone),
            lt: localDateTimeToUtc(nextMonth, '00:00', timeZone),
          },
        },
        include: { sessions: { orderBy: { checkIn: 'asc' } } },
      }),
      this.holidayKeys(organizationId, timeZone, startKey, nextMonth),
      this.prisma.leaveRequest.findMany({
        where: {
          status: 'approved',
          user: {
            organizationId, isActive: true,
            ...(userId ? { id: userId } : userIds ? { id: { in: userIds } } : {}),
          },
          startDate: { lt: localDateTimeToUtc(nextMonth, '00:00', timeZone) },
          endDate: { gte: localDateTimeToUtc(startKey, '00:00', timeZone) },
        },
        select: { userId: true, startDate: true, endDate: true },
      }),
    ]);
    const recordsByUser = new Map<string, Map<string, any>>();
    for (const record of records) {
      const key = getLocalDateKey(record.date, timeZone);
      const userRecords = recordsByUser.get(record.userId) ?? new Map<string, any>();
      userRecords.set(key, record);
      recordsByUser.set(record.userId, userRecords);
    }
    const leaveDatesByUser = new Map<string, Set<string>>();
    for (const leave of leaves) {
      let key = getLocalDateKey(leave.startDate > localDateTimeToUtc(startKey, '00:00', timeZone)
        ? leave.startDate
        : localDateTimeToUtc(startKey, '00:00', timeZone), timeZone);
      const lastKey = getLocalDateKey(leave.endDate, timeZone);
      while (key <= lastKey) {
        const datesForUser = leaveDatesByUser.get(leave.userId) ?? new Set<string>();
        datesForUser.add(key);
        leaveDatesByUser.set(leave.userId, datesForUser);
        const next = new Date(`${key}T00:00:00.000Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        key = next.toISOString().slice(0, 10);
      }
    }

    const countableDateSet = new Set(dates);
    return users.map((employee) => {
      const employeeRecords = recordsByUser.get(employee.id) ?? new Map<string, any>();
      const approvedLeaveDates = new Set(leaveDatesByUser.get(employee.id) ?? []);
      for (const [date, record] of employeeRecords) {
        if (record.statusOverride === 'on_leave') approvedLeaveDates.add(date);
      }
      const leaveDays = [...approvedLeaveDates].filter((date) => countableDateSet.has(date)).length;
      const expectedDates = dates.filter((date) =>
        isWorkingDate(date, settings, holidays) && !approvedLeaveDates.has(date),
      );
      let presentDays = 0;
      let halfDays = 0;
      let absentDays = 0;
      let lateDays = 0;
      let onTimeDays = 0;
      let workingMinutes = 0;
      let completedMinutes = 0;
      let lateMinutes = 0;
      let earlyDepartureMinutes = 0;
      let overtimeMinutes = 0;
      const { officeEndTime } = settings;
      const todayPastShiftEnd = new Date() >= localDateTimeToUtc(todayKey, officeEndTime, timeZone);
      const countToday = month !== todayKey.slice(0, 7) || todayPastShiftEnd;
      const reportDates = expectedDates.filter((date) =>
        date < todayKey || (date === todayKey && countToday),
      );

      for (const [date, record] of employeeRecords) {
        const metrics = calculateDailyAttendance(
          this.sessionsForRecord(record),
          date,
          new Date(),
          timeZone,
          settings,
        );
        workingMinutes += metrics.workingMinutes;
        if (record.checkOut) completedMinutes += metrics.completedWorkingMinutes;
        lateMinutes += metrics.lateMinutes;
        earlyDepartureMinutes += metrics.earlyDepartureMinutes;
        overtimeMinutes += metrics.overtimeMinutes;

        if (!reportDates.includes(date)) continue;
        const sessions = this.sessionsForRecord(record);
        const override: string | null = record.statusOverride ?? null;
        const status = override ?? metrics.status;
        const attended = sessions.length > 0 || !!override;
        if (status === 'half_day' || (!override && metrics.isHalfDay)) halfDays += 1;
        else if (status === 'absent') absentDays += 1;
        else if (attended) presentDays += 1;
        const late = override ? override === 'late' : metrics.lateMinutes > 0;
        if (attended && !late && override !== 'absent') onTimeDays += 1;
        if (late) lateDays += 1;
      }

      const noShowDays = reportDates.filter((date) => !employeeRecords.has(date)).length;
      const expectedDays = reportDates.length;
      absentDays += noShowDays;
      const attendedEquivalents = presentDays + halfDayDeductionEquivalent(halfDays, settings.halfDaysPerDeduction);
      const expectedMinutes = expectedDays * settings.fullDayMinimumMinutes;
      return {
        user: employee,
        totalWorkingDays: expectedDays,
        presentDays,
        absentDays,
        halfDays,
        leaveDays,
        lateDays,
        onTimeDays,
        workingMinutes,
        completedMinutes,
        expectedMinutes,
        attendancePercentage: expectedDays
          ? Math.round((attendedEquivalents / expectedDays) * 10000) / 100
          : 0,
        halfDayDeductionEquivalent: halfDayDeductionEquivalent(halfDays, settings.halfDaysPerDeduction),
        lateMinutes,
        earlyDepartureMinutes,
        overtimeMinutes,
        completedWorkingDays: presentDays + halfDayDeductionEquivalent(halfDays, settings.halfDaysPerDeduction),
        averageDailyMinutes: presentDays + halfDays
          ? Math.round(workingMinutes / (presentDays + halfDays))
          : 0,
      };
    });
  }

  async report(user: any, month: string) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can view attendance reports.');
    const { timeZone, settings } = await this.context(user.organizationId);
    return this.getMonthlyReport(user.organizationId, undefined, month, timeZone, settings, true);
  }

  async dashboard(user: any, month: string) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can view the attendance dashboard.');
    const { timeZone, settings } = await this.context(user.organizationId);
    await this.closeStaleSessions(user.organizationId, timeZone, settings);
    const monthKey = isValidMonth(month) ? month : getLocalDateKey(new Date(), timeZone).slice(0, 7);
    const todayKey = getLocalDateKey(new Date(), timeZone);
    const report = await this.getMonthlyReport(
      user.organizationId, undefined, monthKey, timeZone, settings, monthKey === todayKey.slice(0, 7),
    );
    const tomorrow = new Date(`${todayKey}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowKey = tomorrow.toISOString().slice(0, 10);
    const todayBounds = this.bounds(todayKey, timeZone);
    const holidays = await this.holidayKeys(user.organizationId, timeZone, todayKey, tomorrowKey);
    const workingToday = isWorkingDate(todayKey, settings, holidays);
    const [teamToday, totalEmployees, approvedLeaves] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: {
          user: { organizationId: user.organizationId, isActive: true },
          date: { gte: todayBounds.start, lt: todayBounds.end },
        },
        include: { sessions: { select: { checkIn: true, checkOut: true } } },
      }),
      this.prisma.user.count({ where: { organizationId: user.organizationId, isActive: true } }),
      this.prisma.leaveRequest.findMany({
        where: {
          status: 'approved',
          user: { organizationId: user.organizationId, isActive: true },
          startDate: { lt: todayBounds.end },
          endDate: { gte: todayBounds.start },
        },
        select: { userId: true },
      }),
    ]);
    const onLeaveIds = new Set(approvedLeaves.map(({ userId }) => userId));
    // "Present today" = at least one punch-in today (IST day bounds), whether the
    // session is still open or already closed. The half-day payroll status is not
    // used here: a short completed session must never flip someone to absent.
    // Admin overrides win: present/late/half_day count as present, on_leave as
    // leave, and absent removes the employee from the present count.
    const now = new Date();
    for (const record of teamToday) {
      if (record.statusOverride === 'on_leave') onLeaveIds.add(record.userId);
    }
    const evaluatedToday = teamToday
      .map((record) => ({
        record,
        metrics: calculateDailyAttendance(this.sessionsForRecord(record), todayKey, now, timeZone, settings),
      }))
      .filter(({ record, metrics }) => record.statusOverride
        ? PRESENT_OVERRIDES.has(record.statusOverride)
        : metrics.firstCheckIn !== null);
    const isLateToday = ({ record, metrics }: (typeof evaluatedToday)[number]) => record.statusOverride
      ? record.statusOverride === 'late'
      : isLateArrival(metrics, settings);
    const presentUserIds = new Set(evaluatedToday.map(({ record }) => record.userId));
    const presentToday = presentUserIds.size;
    const lateArrivals = evaluatedToday.filter(isLateToday).length;
    const onTimeEmployees = Math.max(0, presentToday - lateArrivals);
    const halfDays = evaluatedToday.filter(({ metrics }) => metrics.isHalfDay).length;
    const currentlyWorking = evaluatedToday.filter(({ metrics }) => metrics.isOngoing).length;
    const accountedFor = new Set([...presentUserIds, ...onLeaveIds]).size;
    const absentToday = workingToday ? Math.max(0, totalEmployees - accountedFor) : 0;
    const totalMinutes = evaluatedToday.reduce((sum, { metrics }) => sum + metrics.workingMinutes, 0);
    const averageWorkingMinutes = presentToday ? Math.round(totalMinutes / presentToday) : 0;
    const absentEmployees = workingToday
      ? report.filter((entry) =>
        !presentUserIds.has(entry.user.id) && !onLeaveIds.has(entry.user.id),
      ).map((entry) => entry.user)
      : [];
    const currentlyWorkingEmployees = evaluatedToday
      .filter(({ metrics }) => metrics.isOngoing)
      .map(({ record }) => ({
        user: report.find((entry) => entry.user.id === record.userId)?.user ?? { id: record.userId },
        checkIn: record.checkIn,
      }));
    const lateEmployees = evaluatedToday
      .filter(isLateToday)
      .map(({ record }) => report.find((entry) => entry.user.id === record.userId)?.user)
      .filter(Boolean);
    return {
      date: todayKey,
      totalEmployees,
      presentToday,
      absentToday,
      lateArrivals,
      onTimeEmployees,
      halfDays,
      currentlyWorking,
      notPunchedIn: absentToday,
      lateEmployees,
      absentEmployees,
      currentlyWorkingEmployees,
      averageWorkingMinutes,
      averageWorkingHours: Math.round((averageWorkingMinutes / 60) * 100) / 100,
      monthly: report,
    };
  }

  /**
   * Unified month-to-date leave & attendance summary for Admin/HR (everyone)
   * and managers (their department scope only). Employees are rejected.
   */
  async teamSummary(user: any, query: any) {
    const isHr = hasAnyRole(user, HR_ROLES);
    const isManager = hasAnyRole(user, MANAGER_ROLES);
    if (!isHr && !isManager) {
      throw new ForbiddenException('Only Admin, HR or managers can view the team leave summary.');
    }
    const { timeZone, settings } = await this.context(user.organizationId);
    const scopeIds = await this.scopeUserIds(user.organizationId, user);
    const currentMonthKey = getLocalDateKey(new Date(), timeZone).slice(0, 7);
    const month = typeof query.month === 'string' && isValidMonth(query.month) ? query.month : currentMonthKey;
    const report = await this.getMonthlyReport(
      user.organizationId, undefined, month, timeZone, settings,
      month === currentMonthKey, scopeIds ?? undefined,
    );
    const ids = report.map((entry) => entry.user.id);
    const [profiles, people] = await Promise.all([
      this.prisma.employeeProfile.findMany({
        where: { userId: { in: ids } },
        select: { userId: true, leaveBalance: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, avatar: true, department: { select: { id: true, name: true } } },
      }),
    ]);
    const balanceByUser = new Map(profiles.map((profile) => [profile.userId, profile.leaveBalance]));
    const personById = new Map(people.map((person) => [person.id, person]));
    const LOW_BALANCE_THRESHOLD = 5;

    let rows = report.map((entry) => {
      const person = personById.get(entry.user.id);
      return {
        user: {
          ...entry.user,
          avatar: person?.avatar ?? null,
          department: (person?.department ?? entry.user.department ?? null) as { id: string; name: string } | null,
        },
        presentDays: entry.presentDays,
        halfDays: entry.halfDays,
        absentDays: entry.absentDays,
        leaveDays: entry.leaveDays,
        leaveBalance: balanceByUser.has(entry.user.id) ? balanceByUser.get(entry.user.id) ?? null : null,
      };
    });

    // KPI strip totals reflect the full visible scope, before UI filters.
    const summary = {
      totalStaff: rows.length,
      totalPresentDays: rows.reduce((sum, row) => sum + row.presentDays, 0),
      totalHalfDays: rows.reduce((sum, row) => sum + row.halfDays, 0),
      totalLeavesTaken: rows.reduce((sum, row) => sum + row.leaveDays, 0),
    };

    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase().slice(0, 100) : '';
    const departmentId = typeof query.departmentId === 'string' ? query.departmentId : '';
    const filter = typeof query.filter === 'string' ? query.filter : '';
    const departments = [...new Map(rows
      .filter((row) => row.user.department?.id)
      .map((row) => [row.user.department!.id, row.user.department!])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
    rows = rows.filter((row) =>
      (!search || `${row.user.firstName ?? ''} ${row.user.lastName ?? ''} ${row.user.email ?? ''}`.toLowerCase().includes(search)) &&
      (!departmentId || (departmentId === 'none' ? !row.user.department : row.user.department?.id === departmentId)) &&
      (!filter ||
        (filter === 'has_leaves' && row.leaveDays > 0) ||
        (filter === 'has_half_days' && row.halfDays > 0) ||
        (filter === 'low_balance' && row.leaveBalance !== null && row.leaveBalance <= LOW_BALANCE_THRESHOLD)),
    );
    return { month, timeZone, lowBalanceThreshold: LOW_BALANCE_THRESHOLD, summary, departments, rows };
  }

  /**
   * Admin/Super-Admin-only persona-wise leave view: every active employee with
   * their department, role persona, current leave status and a balance
   * breakdown (total left plus approved leave days taken this year split by
   * type, pending and upcoming approved days).
   */
  async leavePersona(user: any, query: any) {
    if (!hasAnyRole(user, PRIVILEGED_ROLES)) {
      throw new ForbiddenException('Only Admin or Super Admin can view the leave persona summary.');
    }
    const { timeZone } = await this.context(user.organizationId);
    const now = new Date();
    const todayKey = getLocalDateKey(now, timeZone);
    const yearKey = todayKey.slice(0, 4);
    const yearStart = localDateTimeToUtc(`${yearKey}-01-01`, '00:00', timeZone);
    const nextYearStart = localDateTimeToUtc(`${Number(yearKey) + 1}-01-01`, '00:00', timeZone);
    const todayStart = localDateTimeToUtc(todayKey, '00:00', timeZone);
    const { end: tomorrowStart } = this.bounds(todayKey, timeZone);

    const [users, leaves] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId: user.organizationId, isActive: true },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          avatar: true,
          department: { select: { id: true, name: true } },
          roles: { select: { role: { select: { name: true } } } },
          employeeProfile: { select: { designation: true, employmentStatus: true, leaveBalance: true } },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          user: { organizationId: user.organizationId, isActive: true },
          startDate: { lt: nextYearStart },
          endDate: { gte: yearStart },
        },
        select: { userId: true, type: true, startDate: true, endDate: true, days: true, status: true },
      }),
    ]);

    const leavesByUser = new Map<string, typeof leaves>();
    for (const leave of leaves) {
      const list = leavesByUser.get(leave.userId) ?? [];
      list.push(leave);
      leavesByUser.set(leave.userId, list);
    }

    const rows = users.map((employee) => {
      const roleNames = [...new Set(employee.roles.map((ur) => ur.role?.name).filter((n): n is string => !!n))];
      const breakdown = { casual: 0, sick: 0, earned: 0, unpaid: 0, other: 0 };
      let leavesTaken = 0;
      let pendingDays = 0;
      let upcomingDays = 0;
      let onLeave = false;
      let hasPending = false;
      let hasApprovedUpcoming = false;
      let nextLeave: { type: string; startDate: Date; endDate: Date; days: number } | null = null;

      for (const leave of leavesByUser.get(employee.id) ?? []) {
        if (leave.status === 'approved') {
          if (leave.startDate < tomorrowStart && leave.endDate >= todayStart) onLeave = true;
          if (leave.startDate >= tomorrowStart) {
            hasApprovedUpcoming = true;
            upcomingDays += leave.days;
            if (!nextLeave || leave.startDate < nextLeave.startDate) {
              nextLeave = { type: leave.type, startDate: leave.startDate, endDate: leave.endDate, days: leave.days };
            }
          }
          leavesTaken += leave.days;
          const type = (leave.type || 'casual').toLowerCase();
          if (type === 'casual' || type === 'sick' || type === 'earned' || type === 'unpaid') breakdown[type] += leave.days;
          else breakdown.other += leave.days;
        } else if (leave.status === 'pending') {
          hasPending = true;
          pendingDays += leave.days;
        }
      }

      const leaveStatus = onLeave ? 'on_leave' : hasPending ? 'pending' : hasApprovedUpcoming ? 'approved' : 'active';
      return {
        user: {
          id: employee.id,
          firstName: employee.firstName,
          lastName: employee.lastName,
          email: employee.email,
          avatar: employee.avatar,
          department: employee.department,
        },
        persona: employee.employeeProfile?.designation ?? roleNames[0] ?? employee.department?.name ?? 'Employee',
        roles: roleNames,
        employmentStatus: employee.employeeProfile?.employmentStatus ?? 'active',
        leaveStatus,
        leave: {
          totalLeft: employee.employeeProfile?.leaveBalance ?? null,
          leavesTaken,
          ...breakdown,
          pendingDays,
          upcomingDays,
          nextLeave: nextLeave
            ? { type: nextLeave.type, startDate: nextLeave.startDate, endDate: nextLeave.endDate, days: nextLeave.days }
            : null,
        },
      };
    });

    const persona = typeof query.persona === 'string' ? query.persona.trim().toLowerCase() : '';
    const status = typeof query.status === 'string' ? query.status.trim().toLowerCase() : '';
    const filtered = rows.filter((row) =>
      (!persona ||
        (persona === 'none' ? !row.user.department : row.user.department?.name.toLowerCase() === persona)) &&
      (!status || row.leaveStatus === status),
    );

    const departments = [...new Map(rows
      .filter((row) => row.user.department?.id)
      .map((row) => [row.user.department!.id, row.user.department!])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
    const personas = [...new Set(rows.map((row) => row.persona))].sort((a, b) => a.localeCompare(b));
    const summary = {
      totalStaff: rows.length,
      onLeave: rows.filter((row) => row.leaveStatus === 'on_leave').length,
      pending: rows.filter((row) => row.leaveStatus === 'pending').length,
      approved: rows.filter((row) => row.leaveStatus === 'approved').length,
      active: rows.filter((row) => row.leaveStatus === 'active').length,
      totalLeaveBalance: rows.reduce((sum, row) => sum + (row.leave.totalLeft ?? 0), 0),
    };
    return { timeZone, year: yearKey, summary, departments, personas, rows: filtered };
  }

  async getSettings(user: any) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can manage attendance settings.');
    const { timeZone, settings } = await this.context(user.organizationId);
    return { ...settings, timeZone };
  }

  async updateSettings(user: any, body: any) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can manage attendance settings.');
    await this.context(user.organizationId);
    const current = await this.prisma.attendanceSettings.findUnique({ where: { organizationId: user.organizationId } });
    const values = { ...current, ...body };
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (!timePattern.test(values.officeStartTime) || !timePattern.test(values.officeEndTime) || !timePattern.test(values.halfDayCutoffTime)) {
      throw new BadRequestException('Office times must use 24-hour HH:mm format.');
    }
    // Shift timings are admin-only: HR may save other policy fields, but any
    // change to start/end/cutoff requires Admin or Super Admin.
    const timingChanged = ['officeStartTime', 'officeEndTime', 'halfDayCutoffTime']
      .some((key) => values[key] !== current?.[key]);
    if (timingChanged && !hasAnyRole(user, PRIVILEGED_ROLES)) {
      throw new ForbiddenException('Only Admin or Super Admin can change office shift timings.');
    }
    const startMinute = Number(values.officeStartTime.slice(0, 2)) * 60 + Number(values.officeStartTime.slice(3));
    const endMinute = Number(values.officeEndTime.slice(0, 2)) * 60 + Number(values.officeEndTime.slice(3));
    if (endMinute <= startMinute) throw new BadRequestException('Office end time must be after start time.');
    for (const key of ['gracePeriodMinutes', 'breakDeductionMinutes', 'fullDayMinimumMinutes', 'halfDayMinimumMinutes', 'halfDaysPerDeduction']) {
      if (!Number.isInteger(values[key]) || values[key] < (key === 'halfDaysPerDeduction' ? 1 : 0) || values[key] > 1440) {
        throw new BadRequestException(`${key} must be a valid whole number.`);
      }
    }
    if (values.halfDayMinimumMinutes > values.fullDayMinimumMinutes) {
      throw new BadRequestException('The half-day threshold cannot exceed the full-day threshold.');
    }
    if (!Array.isArray(values.weeklyOffDays) || values.weeklyOffDays.some((day: string) => !WEEKDAYS.includes(day))) {
      throw new BadRequestException('weeklyOffDays must contain valid weekday names.');
    }
    if (typeof values.firstSaturdayOff !== 'boolean' || typeof values.trackEarlyDeparture !== 'boolean') {
      throw new BadRequestException('firstSaturdayOff and trackEarlyDeparture must be boolean values.');
    }
    if (!['absent', 'half_day'].includes(values.belowHalfDayStatus)) {
      throw new BadRequestException('belowHalfDayStatus must be absent or half_day.');
    }
    if (!['after_shift_end', 'after_expected_hours'].includes(values.overtimeMode)) {
      throw new BadRequestException('overtimeMode is invalid.');
    }
    const saved = await this.prisma.attendanceSettings.upsert({
      where: { organizationId: user.organizationId },
      create: {
        organizationId: user.organizationId,
        officeStartTime: values.officeStartTime,
        officeEndTime: values.officeEndTime,
        halfDayCutoffTime: values.halfDayCutoffTime,
        gracePeriodMinutes: values.gracePeriodMinutes,
        breakDeductionMinutes: values.breakDeductionMinutes,
        fullDayMinimumMinutes: values.fullDayMinimumMinutes,
        halfDayMinimumMinutes: values.halfDayMinimumMinutes,
        halfDaysPerDeduction: values.halfDaysPerDeduction,
        weeklyOffDays: values.weeklyOffDays,
        firstSaturdayOff: Boolean(values.firstSaturdayOff),
        belowHalfDayStatus: values.belowHalfDayStatus,
        overtimeMode: values.overtimeMode,
        trackEarlyDeparture: Boolean(values.trackEarlyDeparture),
      },
      update: {
        officeStartTime: values.officeStartTime,
        officeEndTime: values.officeEndTime,
        halfDayCutoffTime: values.halfDayCutoffTime,
        gracePeriodMinutes: values.gracePeriodMinutes,
        breakDeductionMinutes: values.breakDeductionMinutes,
        fullDayMinimumMinutes: values.fullDayMinimumMinutes,
        halfDayMinimumMinutes: values.halfDayMinimumMinutes,
        halfDaysPerDeduction: values.halfDaysPerDeduction,
        weeklyOffDays: values.weeklyOffDays,
        firstSaturdayOff: Boolean(values.firstSaturdayOff),
        belowHalfDayStatus: values.belowHalfDayStatus,
        overtimeMode: values.overtimeMode,
        trackEarlyDeparture: Boolean(values.trackEarlyDeparture),
      },
    });
    await this.audit(user.organizationId, user.id, 'attendance.settings_updated', saved.id, {
      settings: {
        officeStartTime: saved.officeStartTime,
        officeEndTime: saved.officeEndTime,
        gracePeriodMinutes: saved.gracePeriodMinutes,
        fullDayMinimumMinutes: saved.fullDayMinimumMinutes,
        halfDayMinimumMinutes: saved.halfDayMinimumMinutes,
      },
    });
    return { ...normalizeSettings(saved), timeZone: (await this.context(user.organizationId)).timeZone };
  }

  async createCorrection(user: any, body: any) {
    const { timeZone } = await this.context(user.organizationId);
    const targetUserId = hasAnyRole(user, HR_ROLES) && body.userId ? String(body.userId) : user.id;
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, organizationId: user.organizationId, isActive: true },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('Employee not found.');
    const date = typeof body.date === 'string' && isValidDateKey(body.date) ? body.date : null;
    if (!date) throw new BadRequestException('date must use a valid YYYY-MM-DD date.');
    if (date > getLocalDateKey(new Date(), timeZone)) {
      throw new BadRequestException('Attendance corrections cannot be requested for a future date.');
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
    if (!reason) throw new BadRequestException('A correction reason is required.');
    const requestedCheckIn = body.requestedCheckInTime
      ? parseLocalTime(date, body.requestedCheckInTime, timeZone, 'requestedCheckInTime')
      : body.requestedCheckIn
        ? parseDate(body.requestedCheckIn, 'requestedCheckIn')
        : null;
    const requestedCheckOut = body.requestedCheckOutTime
      ? parseLocalTime(date, body.requestedCheckOutTime, timeZone, 'requestedCheckOutTime')
      : body.requestedCheckOut
        ? parseDate(body.requestedCheckOut, 'requestedCheckOut')
        : null;
    for (const value of [requestedCheckIn, requestedCheckOut]) {
      if (value && getLocalDateKey(value, timeZone) !== date) {
        throw new BadRequestException('Requested times must be on the selected attendance date.');
      }
    }
    if (!requestedCheckIn && !requestedCheckOut) throw new BadRequestException('Provide at least one corrected time.');
    if (requestedCheckIn && requestedCheckOut && requestedCheckOut <= requestedCheckIn) {
      throw new BadRequestException('Requested check-out must be after check-in.');
    }
    const bounds = this.bounds(date, timeZone);
    const record = await this.prisma.attendanceRecord.findFirst({
      where: { userId: targetUserId, date: { gte: bounds.start, lt: bounds.end } },
      select: { id: true },
    });
    return this.prisma.attendanceCorrection.create({
      data: {
        organizationId: user.organizationId,
        attendanceRecordId: record?.id,
        userId: targetUserId,
        requestedById: user.id,
        date: bounds.start,
        requestedCheckIn,
        requestedCheckOut,
        reason,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        requestedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async listCorrections(user: any, status?: string) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can review attendance corrections.');
    if (status && !['pending', 'approved', 'rejected'].includes(status)) {
      throw new BadRequestException('Invalid correction status.');
    }
    return this.prisma.attendanceCorrection.findMany({
      where: { organizationId: user.organizationId, ...(status ? { status } : {}) },
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        requestedBy: { select: { id: true, firstName: true, lastName: true } },
        reviewedBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listMyCorrections(user: any) {
    return this.prisma.attendanceCorrection.findMany({
      where: { organizationId: user.organizationId, userId: user.id },
      include: { reviewedBy: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async decideCorrection(user: any, id: string, body: any) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can review attendance corrections.');
    if (!['approved', 'rejected'].includes(body.status)) {
      throw new BadRequestException('status must be approved or rejected.');
    }
    const correction = await this.prisma.attendanceCorrection.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!correction) throw new NotFoundException('Attendance correction not found.');
    if (correction.status !== 'pending') throw new BadRequestException('This correction has already been reviewed.');
    const reviewNotes = typeof body.reviewNotes === 'string' ? body.reviewNotes.trim().slice(0, 1000) : null;
    const now = new Date();
    const attendanceContext = body.status === 'approved'
      ? await this.context(user.organizationId)
      : null;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.attendanceCorrection.updateMany({
        where: { id, organizationId: user.organizationId, status: 'pending' },
        data: { status: body.status, reviewedById: user.id, reviewedAt: now, reviewNotes },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('This correction has already been reviewed.');
      }
      if (body.status === 'approved') {
        if (!attendanceContext) throw new InternalServerErrorException('Attendance settings were not loaded.');
        const { timeZone, settings } = attendanceContext;
        const dateKey = getLocalDateKey(correction.date, timeZone);
        let record = correction.attendanceRecordId
          ? await tx.attendanceRecord.findUnique({
            where: { id: correction.attendanceRecordId },
            include: { sessions: { orderBy: { checkIn: 'asc' } } },
          })
          : null;
        if (!record) {
          record = await tx.attendanceRecord.create({
            data: { userId: correction.userId, date: correction.date, status: 'absent' },
            include: { sessions: true },
          });
        }
        if (record.sessions.length === 0 && record.checkIn) {
          const legacySession = await tx.attendanceSession.create({
            data: {
              organizationId: user.organizationId,
              recordId: record.id,
              userId: correction.userId,
              checkIn: record.checkIn,
              checkOut: record.checkOut,
              source: 'manual',
            },
          });
          record.sessions.push(legacySession);
        }
        if (
          correction.requestedCheckIn &&
          !correction.requestedCheckOut &&
          dateKey < getLocalDateKey(now, timeZone) &&
          !record.sessions.some((session) => session.checkOut !== null)
        ) {
          throw new BadRequestException('A completed check-out time is required for a past attendance correction.');
        }
        const sessions = [...record.sessions];
        if (correction.requestedCheckIn) {
          const first = sessions[0];
          if (first) {
            sessions[0] = await tx.attendanceSession.update({
              where: { id: first.id },
              data: { checkIn: correction.requestedCheckIn, source: 'manual' },
            });
          } else {
            sessions.push(await tx.attendanceSession.create({
              data: {
                organizationId: user.organizationId,
                recordId: record.id,
                userId: correction.userId,
                checkIn: correction.requestedCheckIn,
                source: 'manual',
              },
            }));
          }
        }
        if (correction.requestedCheckOut) {
          const lastIndex = sessions.length - 1;
          const last = sessions[lastIndex];
          if (last) {
            const checkIn = last.checkIn;
            if (correction.requestedCheckOut <= checkIn) {
              throw new BadRequestException('Check-out must be after check-in.');
            }
            sessions[lastIndex] = await tx.attendanceSession.update({
              where: { id: last.id },
              data: { checkOut: correction.requestedCheckOut, source: 'manual' },
            });
          } else if (correction.requestedCheckIn) {
            if (correction.requestedCheckOut <= correction.requestedCheckIn) {
              throw new BadRequestException('Check-out must be after check-in.');
            }
            sessions.push(await tx.attendanceSession.create({
              data: {
                organizationId: user.organizationId,
                recordId: record.id,
                userId: correction.userId,
                checkIn: correction.requestedCheckIn,
                checkOut: correction.requestedCheckOut,
                source: 'manual',
              },
            }));
          } else {
            throw new BadRequestException('A check-in is required before setting check-out.');
          }
        }
        const { start: dayStart } = this.bounds(dateKey, timeZone);
        const savedSessions = await tx.attendanceSession.findMany({
          where: { recordId: record.id },
          orderBy: { checkIn: 'asc' },
          select: { checkIn: true, checkOut: true },
        });
        const metrics = calculateDailyAttendance(savedSessions, dateKey, now, timeZone, settings);
        const allClosed = savedSessions.length > 0 && savedSessions.every((session) => session.checkOut !== null);
        await tx.attendanceRecord.update({
          where: { id: record.id },
          data: {
            date: dayStart,
            checkIn: metrics.firstCheckIn,
            checkOut: allClosed ? metrics.lastCheckOut : null,
            totalHours: allClosed ? new Prisma.Decimal((metrics.workingMinutes / 60).toFixed(2)) : null,
            status: metrics.status,
            lateMinutes: metrics.lateMinutes,
            earlyDepartureMinutes: metrics.earlyDepartureMinutes,
            overtimeMinutes: metrics.overtimeMinutes,
            halfDay: metrics.isHalfDay,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          userId: user.id,
          action: `attendance.correction_${body.status}`,
          resource: 'attendance_correction',
          resourceId: id,
          changes: { userId: correction.userId, reason: correction.reason, reviewNotes },
        },
      });
    });
    return this.prisma.attendanceCorrection.findUnique({ where: { id } });
  }

  async editRecord(user: any, id: string, body: any) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only HR can edit attendance records.');
    const { timeZone, settings } = await this.context(user.organizationId);
    const record = await this.prisma.attendanceRecord.findFirst({
      where: { id, user: { organizationId: user.organizationId } },
      include: { sessions: { orderBy: { checkIn: 'asc' } } },
    });
    if (!record) throw new NotFoundException('Attendance record not found.');
    const dateKey = getLocalDateKey(record.date, timeZone);
    const changes: Record<string, unknown> = {};
    if (body.notes !== undefined) {
      if (typeof body.notes !== 'string') throw new BadRequestException('notes must be text.');
      changes.notes = body.notes.trim().slice(0, 1000) || null;
    }
    const checkIn = body.checkInTime
      ? parseLocalTime(dateKey, body.checkInTime, timeZone, 'checkInTime')
      : body.checkIn
        ? parseDate(body.checkIn, 'checkIn')
        : null;
    const checkOut = body.checkOutTime
      ? parseLocalTime(dateKey, body.checkOutTime, timeZone, 'checkOutTime')
      : body.checkOut
        ? parseDate(body.checkOut, 'checkOut')
        : null;
    for (const value of [checkIn, checkOut]) {
      if (value && getLocalDateKey(value, timeZone) !== dateKey) {
        throw new BadRequestException('Corrected times must stay on the attendance date.');
      }
    }
    const proposedSessions = record.sessions.length
      ? record.sessions.map((session) => ({ id: session.id, checkIn: session.checkIn, checkOut: session.checkOut }))
      : record.checkIn
        ? [{ id: null as string | null, checkIn: record.checkIn, checkOut: record.checkOut }]
        : [];
    if ((checkIn || checkOut) && !proposedSessions.length && !checkIn) {
      throw new BadRequestException('A check-in is required before setting check-out.');
    }
    if ((checkIn || checkOut) && !proposedSessions.length && checkIn) {
      proposedSessions.push({ id: null, checkIn, checkOut });
    } else {
      if (checkIn) proposedSessions[0].checkIn = checkIn;
      if (checkOut) proposedSessions[proposedSessions.length - 1].checkOut = checkOut;
    }
    for (let index = 0; index < proposedSessions.length; index += 1) {
      const session = proposedSessions[index];
      if (session.checkOut && session.checkOut <= session.checkIn) {
        throw new BadRequestException('Check-out must be after check-in.');
      }
      if (index > 0) {
        const previous = proposedSessions[index - 1];
        if (!previous.checkOut || previous.checkOut > session.checkIn) {
          throw new BadRequestException('Attendance sessions cannot overlap.');
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      let sessionIds = record.sessions.map((session) => session.id);
      if (!sessionIds.length && proposedSessions.length) {
        const firstSession = await tx.attendanceSession.create({
          data: {
            organizationId: user.organizationId,
            recordId: record.id,
            userId: record.userId,
            checkIn: proposedSessions[0].checkIn,
            checkOut: proposedSessions[0].checkOut,
            source: 'manual',
          },
        });
        sessionIds = [firstSession.id];
      } else {
        if (checkIn && sessionIds.length) {
          await tx.attendanceSession.update({
            where: { id: sessionIds[0] },
            data: { checkIn: proposedSessions[0].checkIn, source: 'manual' },
          });
        }
        if (checkOut && sessionIds.length) {
          const lastIndex = sessionIds.length - 1;
          await tx.attendanceSession.update({
            where: { id: sessionIds[lastIndex] },
            data: { checkOut: proposedSessions[lastIndex].checkOut, source: 'manual' },
          });
        }
      }

      const sessions = await tx.attendanceSession.findMany({
        where: { recordId: record.id },
        orderBy: { checkIn: 'asc' },
        select: { checkIn: true, checkOut: true },
      });
      const metrics = calculateDailyAttendance(sessions, dateKey, new Date(), timeZone, settings);
      const allClosed = sessions.length > 0 && sessions.every((session) => session.checkOut !== null);
      const saved = await tx.attendanceRecord.update({
        where: { id },
        data: {
          ...changes,
          checkIn: metrics.firstCheckIn,
          checkOut: allClosed ? metrics.lastCheckOut : null,
          totalHours: allClosed ? new Prisma.Decimal((metrics.workingMinutes / 60).toFixed(2)) : null,
          status: metrics.status,
          lateMinutes: metrics.lateMinutes,
          earlyDepartureMinutes: metrics.earlyDepartureMinutes,
          overtimeMinutes: metrics.overtimeMinutes,
          halfDay: metrics.isHalfDay,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          userId: user.id,
          action: 'attendance.record_updated',
          resource: 'attendance',
          resourceId: id,
          changes: {
            before: { checkIn: record.checkIn, checkOut: record.checkOut, notes: record.notes },
            after: {
              checkIn: metrics.firstCheckIn?.toISOString() ?? null,
              checkOut: metrics.lastCheckOut?.toISOString() ?? null,
              notes: typeof changes.notes === 'string' ? changes.notes : record.notes,
            },
          },
        },
      });
      return tx.attendanceRecord.findUnique({
        where: { id: saved.id },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } } },
          sessions: { orderBy: { checkIn: 'asc' } },
        },
      });
    });
    return updated ? this.serializeRecord(updated) : null;
  }

  private requireAttendanceAdmin(user: any) {
    if (!hasAnyRole(user, HR_ROLES)) throw new ForbiddenException('Only Admin or HR can manage employee attendance.');
  }

  /** Every visible employee's attendance for one IST date, for the admin/manager panel. */
  async manage(user: any, query: any) {
    if (!hasAnyRole(user, HR_ROLES) && !hasAnyRole(user, MANAGER_ROLES)) {
      throw new ForbiddenException('Only Admin, HR or managers can view team attendance.');
    }
    const organizationId = user.organizationId;
    const { timeZone, settings } = await this.context(organizationId);
    const scopeIds = await this.scopeUserIds(organizationId, user);
    await this.closeStaleSessions(organizationId, timeZone, settings);
    const now = new Date();
    const todayKey = getLocalDateKey(now, timeZone);
    const dateKey = typeof query.date === 'string' && isValidDateKey(query.date) ? query.date : todayKey;
    if (dateKey > todayKey) throw new BadRequestException('Attendance cannot be managed for a future date.');
    const { start, end } = this.bounds(dateKey, timeZone);
    const [users, records, leaves, holidays] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          organizationId, isActive: true,
          ...(scopeIds ? { id: { in: scopeIds } } : {}),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          avatar: true,
          department: { select: { id: true, name: true } },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          user: { organizationId },
          ...(scopeIds ? { userId: { in: scopeIds } } : {}),
          date: { gte: start, lt: end },
        },
        include: { sessions: { orderBy: { checkIn: 'asc' } } },
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          status: 'approved', user: { organizationId },
          ...(scopeIds ? { userId: { in: scopeIds } } : {}),
          startDate: { lt: end }, endDate: { gte: start },
        },
        select: { userId: true },
      }),
      this.holidayKeys(organizationId, timeZone, dateKey, getLocalDateKey(end, timeZone)),
    ]);
    const workingDay = isWorkingDate(dateKey, settings, holidays);
    const leaveIds = new Set(leaves.map(({ userId }) => userId));
    const recordByUser = new Map(records.map((record) => [record.userId, record]));
    // Month-to-date present / half-day / leave / absent counts for the selected day.
    const monthKey = dateKey.slice(0, 7);
    const monthReport = await this.getMonthlyReport(
      organizationId, undefined, monthKey, timeZone, settings, monthKey === todayKey.slice(0, 7), scopeIds ?? undefined,
    );
    const statsByUser = new Map(monthReport.map((entry) => [entry.user.id, entry]));
    const monthStatsFor = (userId: string) => {
      const entry = statsByUser.get(userId);
      return entry
        ? { presentDays: entry.presentDays, halfDays: entry.halfDays, leaveDays: entry.leaveDays, absentDays: entry.absentDays }
        : { presentDays: 0, halfDays: 0, leaveDays: 0, absentDays: 0 };
    };
    const allRows = users.map((employee) => {
      const record = recordByUser.get(employee.id) ?? null;
      const sessions = record ? this.sessionsForRecord(record) : [];
      const metrics = calculateDailyAttendance(sessions, dateKey, now, timeZone, settings);
      const sources = new Set((record?.sessions ?? []).map((session) => session.source));
      const flags: string[] = [];
      if (sources.has('auto_closed')) flags.push('Auto-closed');
      if (sources.has('admin_closed')) flags.push('Force punched out');
      if (sources.has('manual')) flags.push('Edited');
      if (record?.statusOverride) flags.push('Status override');
      if (leaveIds.has(employee.id)) flags.push('Approved leave');
      return {
        user: employee,
        date: dateKey,
        recordId: record?.id ?? null,
        status: displayAttendanceStatus({
          override: record?.statusOverride,
          metrics,
          policy: settings,
          isToday: dateKey === todayKey,
          onLeave: leaveIds.has(employee.id),
          workingDay,
        }),
        statusOverride: record?.statusOverride ?? null,
        firstCheckIn: metrics.firstCheckIn,
        lastCheckOut: metrics.lastCheckOut,
        workingMinutes: metrics.workingMinutes,
        lateMinutes: metrics.lateMinutes,
        isOngoing: metrics.isOngoing,
        sessionsCount: sessions.length,
        sessions: record ? this.serializeRecord(record).sessions : [],
        notes: record?.notes ?? null,
        flags,
        monthStats: monthStatsFor(employee.id),
      };
    });
    const summary = allRows.reduce<Record<string, number>>((counts, row) => {
      counts[row.status] = (counts[row.status] ?? 0) + 1;
      return counts;
    }, { total: allRows.length });
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase().slice(0, 100) : '';
    const departmentId = typeof query.departmentId === 'string' ? query.departmentId : '';
    const status = typeof query.status === 'string' ? query.status : '';
    const rows = allRows.filter((row) =>
      (!search || `${row.user.firstName ?? ''} ${row.user.lastName ?? ''} ${row.user.email ?? ''}`.toLowerCase().includes(search)) &&
      (!departmentId || (departmentId === 'none' ? !row.user.department : row.user.department?.id === departmentId)) &&
      (!status || row.status === status),
    );
    const departments = [...new Map(users
      .filter((employee) => employee.department)
      .map((employee) => [employee.department!.id, employee.department!])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
    return { date: dateKey, today: todayKey, timeZone, workingDay, summary, departments, rows };
  }

  async forcePunchOut(user: any, employeeId: string, body: any) {
    this.requireAttendanceAdmin(user);
    const { timeZone, settings } = await this.context(user.organizationId);
    const open = await this.prisma.attendanceSession.findFirst({
      where: { userId: employeeId, organizationId: user.organizationId, checkOut: null },
      select: { id: true, recordId: true, checkIn: true, record: { select: { date: true, notes: true } } },
    });
    if (!open) throw new BadRequestException('This employee has no open attendance session.');
    const now = new Date();
    const closeAt = body?.time
      ? parseLocalTime(getLocalDateKey(open.checkIn, timeZone), body.time, timeZone, 'Punch-out time')
      : now;
    if (closeAt <= open.checkIn) throw new BadRequestException('Punch-out time must be after the punch-in time.');
    if (closeAt > now) throw new BadRequestException('Punch-out time cannot be in the future.');
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    const closed = await this.prisma.attendanceSession.updateMany({
      where: { id: open.id, checkOut: null },
      data: { checkOut: closeAt, source: 'admin_closed' },
    });
    if (closed.count !== 1) throw new BadRequestException('This session has already been punched out.');
    if (reason) {
      const line = `Force punch-out: ${reason}`;
      await this.prisma.attendanceRecord.update({
        where: { id: open.recordId },
        data: { notes: open.record.notes ? `${open.record.notes}\n${line}` : line },
      });
    }
    await this.updateRecordMetrics(open.recordId, getLocalDateKey(open.record.date, timeZone), timeZone, settings);
    await this.audit(user.organizationId, user.id, 'attendance.force_punch_out', open.recordId, {
      employeeId,
      sessionId: open.id,
      checkOut: closeAt.toISOString(),
      reason: reason || null,
    });
    return { ok: true, checkOut: closeAt };
  }

  /**
   * Admin add/edit of one employee's day: replaces the day's punch sessions
   * (keeping photos of retained sessions), sets or clears a status override,
   * and saves the admin note. Times are HH:mm in the organization time zone.
   */
  async saveDay(user: any, employeeId: string, dateKey: string, body: any) {
    this.requireAttendanceAdmin(user);
    if (!isValidDateKey(dateKey)) throw new BadRequestException('date must use a valid YYYY-MM-DD date.');
    const { timeZone, settings } = await this.context(user.organizationId);
    const now = new Date();
    const todayKey = getLocalDateKey(now, timeZone);
    if (dateKey > todayKey) throw new BadRequestException('Attendance cannot be marked for a future date.');
    const employee = await this.prisma.user.findFirst({
      where: { id: employeeId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException('Employee not found.');
    const rawStatus = body?.status;
    const statusOverride = rawStatus === undefined || rawStatus === null || rawStatus === '' || rawStatus === 'auto'
      ? null
      : rawStatus;
    if (statusOverride !== null && !isAdminAttendanceStatus(statusOverride)) {
      throw new BadRequestException('status must be present, absent, half_day, on_leave, late, or auto.');
    }
    if (body?.notes !== undefined && body.notes !== null && typeof body.notes !== 'string') {
      throw new BadRequestException('notes must be text.');
    }
    const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 1000) || null : undefined;
    if (!Array.isArray(body?.sessions) || body.sessions.length > 20) {
      throw new BadRequestException('sessions must be a list of up to 20 punch sessions.');
    }
    const proposed = body.sessions.map((session: any, index: number) => ({
      id: typeof session?.id === 'string' ? session.id : null,
      checkIn: parseLocalTime(dateKey, session?.checkIn, timeZone, `Session ${index + 1} punch in`),
      checkOut: session?.checkOut
        ? parseLocalTime(dateKey, session.checkOut, timeZone, `Session ${index + 1} punch out`)
        : null,
    })).sort((a: { checkIn: Date }, b: { checkIn: Date }) => a.checkIn.getTime() - b.checkIn.getTime()) as {
      id: string | null; checkIn: Date; checkOut: Date | null;
    }[];
    proposed.forEach((session, index) => {
      if (session.checkIn > now || (session.checkOut && session.checkOut > now)) {
        throw new BadRequestException('Punch times cannot be in the future.');
      }
      if (session.checkOut && session.checkOut <= session.checkIn) {
        throw new BadRequestException('Each punch out must be after its punch in.');
      }
      if (!session.checkOut && (index !== proposed.length - 1 || dateKey !== todayKey)) {
        throw new BadRequestException('Only the last session of today can be left open; add a punch-out time.');
      }
      const previous = proposed[index - 1];
      if (previous && (!previous.checkOut || previous.checkOut > session.checkIn)) {
        throw new BadRequestException('Punch sessions cannot overlap.');
      }
    });

    const { start, end } = this.bounds(dateKey, timeZone);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const record = await tx.attendanceRecord.findFirst({
          where: { userId: employeeId, date: { gte: start, lt: end } },
          include: { sessions: true },
        }) ?? await tx.attendanceRecord.create({
          data: { userId: employeeId, date: start, status: 'absent' },
          include: { sessions: true },
        });
        const existing = new Map(record.sessions.map((session) => [session.id, session]));
        const keptIds = new Set(proposed.filter((session) => session.id && existing.has(session.id)).map((session) => session.id!));
        await tx.attendanceSession.deleteMany({
          where: { recordId: record.id, id: { notIn: [...keptIds] } },
        });
        for (const session of proposed) {
          const current = session.id ? existing.get(session.id) : undefined;
          if (current) {
            const changed = current.checkIn.getTime() !== session.checkIn.getTime() ||
              (current.checkOut?.getTime() ?? null) !== (session.checkOut?.getTime() ?? null);
            if (changed) {
              await tx.attendanceSession.update({
                where: { id: current.id },
                data: { checkIn: session.checkIn, checkOut: session.checkOut, source: 'manual' },
              });
            }
          } else {
            await tx.attendanceSession.create({
              data: {
                organizationId: user.organizationId,
                recordId: record.id,
                userId: employeeId,
                checkIn: session.checkIn,
                checkOut: session.checkOut,
                source: 'manual',
              },
            });
          }
        }
        const metrics = calculateDailyAttendance(proposed, dateKey, now, timeZone, settings);
        const allClosed = proposed.length > 0 && proposed.every((session) => session.checkOut !== null);
        await tx.attendanceRecord.update({
          where: { id: record.id },
          data: {
            ...(notes !== undefined ? { notes } : {}),
            statusOverride,
            checkIn: metrics.firstCheckIn,
            checkOut: allClosed ? metrics.lastCheckOut : null,
            totalHours: allClosed ? new Prisma.Decimal((metrics.workingMinutes / 60).toFixed(2)) : null,
            status: metrics.status,
            lateMinutes: metrics.lateMinutes,
            earlyDepartureMinutes: metrics.earlyDepartureMinutes,
            overtimeMinutes: metrics.overtimeMinutes,
            halfDay: metrics.isHalfDay,
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            userId: user.id,
            action: 'attendance.admin_saved_day',
            resource: 'attendance',
            resourceId: record.id,
            changes: {
              employeeId,
              date: dateKey,
              before: {
                statusOverride: record.statusOverride,
                notes: record.notes,
                sessions: record.sessions.map((session) => ({
                  checkIn: session.checkIn.toISOString(),
                  checkOut: session.checkOut?.toISOString() ?? null,
                })),
              },
              after: {
                statusOverride,
                notes: notes !== undefined ? notes : record.notes,
                sessions: proposed.map((session) => ({
                  checkIn: session.checkIn.toISOString(),
                  checkOut: session.checkOut?.toISOString() ?? null,
                })),
              },
            },
          },
        });
        return { ok: true, recordId: record.id };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('This employee already has another open session. Punch it out before leaving a session open.');
      }
      throw error;
    }
  }

  private async audit(organizationId: string, userId: string, action: string, resourceId: string, changes: Prisma.InputJsonValue) {
    await this.prisma.auditLog.create({
      data: {
        organizationId,
        userId,
        action,
        resource: 'attendance',
        resourceId,
        changes,
      },
    });
  }
}

@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('today')
  today(@Request() req: any) {
    return this.attendance.today(req.user);
  }

  @Post('check-in')
  @UseInterceptors(FileInterceptor('photo', {
    storage: memoryStorage(),
    limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  }))
  checkIn(@Request() req: any, @UploadedFile() photo: PhotoFile) {
    return this.attendance.checkIn(req.user, photo);
  }

  @Post('check-out')
  @UseInterceptors(FileInterceptor('photo', {
    storage: memoryStorage(),
    limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  }))
  checkOut(@Request() req: any, @UploadedFile() photo: PhotoFile) {
    return this.attendance.checkOut(req.user, photo);
  }

  @Get('webauthn/status')
  webauthnStatus(@Request() req: any) {
    return this.attendance.webauthnStatus(req.user);
  }

  @Post('webauthn/register/options')
  webauthnRegisterOptions(@Request() req: any) {
    return this.attendance.webauthnRegisterOptions(req.user);
  }

  @Post('webauthn/register')
  webauthnRegister(@Request() req: any, @Body() body: any) {
    return this.attendance.webauthnRegister(req.user, body);
  }

  @Post('webauthn/auth/options')
  webauthnAuthOptions(@Request() req: any) {
    return this.attendance.webauthnAuthOptions(req.user);
  }

  @Post('webauthn/check-in')
  webauthnCheckIn(@Request() req: any, @Body() body: any) {
    return this.attendance.webauthnCheckIn(req.user, body);
  }

  @Get()
  list(@Request() req: any, @Query() query: any) {
    return this.attendance.list(req.user, query);
  }

  @Get('dashboard')
  dashboard(@Request() req: any, @Query('month') month?: string) {
    return this.attendance.dashboard(req.user, month ?? '');
  }

  @Get('manage')
  manage(@Request() req: any, @Query() query: any) {
    return this.attendance.manage(req.user, query);
  }

  @Post('manage/:userId/force-punch-out')
  forcePunchOut(@Request() req: any, @Param('userId') userId: string, @Body() body: any) {
    return this.attendance.forcePunchOut(req.user, userId, body);
  }

  @Put('manage/:userId/:date')
  saveDay(@Request() req: any, @Param('userId') userId: string, @Param('date') date: string, @Body() body: any) {
    return this.attendance.saveDay(req.user, userId, date, body);
  }

  @Get('team-summary')
  teamSummary(@Request() req: any, @Query() query: any) {
    return this.attendance.teamSummary(req.user, query);
  }

  @Get('leave-persona')
  leavePersona(@Request() req: any, @Query() query: any) {
    return this.attendance.leavePersona(req.user, query);
  }

  @Get('report')
  report(@Request() req: any, @Query('month') month: string) {
    return this.attendance.report(req.user, month);
  }

  @Get('settings')
  getSettings(@Request() req: any) {
    return this.attendance.getSettings(req.user);
  }

  @Put('settings')
  updateSettings(@Request() req: any, @Body() body: any) {
    return this.attendance.updateSettings(req.user, body);
  }

  @Get('corrections')
  corrections(@Request() req: any, @Query('status') status?: string) {
    return this.attendance.listCorrections(req.user, status);
  }

  @Get('corrections/mine')
  myCorrections(@Request() req: any) {
    return this.attendance.listMyCorrections(req.user);
  }

  @Post('corrections')
  createCorrection(@Request() req: any, @Body() body: any) {
    return this.attendance.createCorrection(req.user, body);
  }

  @Patch('corrections/:id')
  decideCorrection(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.attendance.decideCorrection(req.user, id, body);
  }

  @Patch(':id')
  editRecord(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.attendance.editRecord(req.user, id, body);
  }

  @Get('photos/:sessionId/:type')
  async photo(@Request() req: any, @Param('sessionId') sessionId: string, @Param('type') type: string, @Res() res: Response) {
    const photo = await this.attendance.photo(req.user, sessionId, type);
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(photo.path);
  }
}

@Module({
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
