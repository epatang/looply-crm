import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, HR_ROLES, PRIVILEGED_ROLES, hasAnyRole } from '../common/roles';
import { NotificationsService } from '../notifications/notifications.service';

/** Default annual leave quota applied when an employee has no profile/balance yet. */
const DEFAULT_LEAVE_QUOTA = 20;

@Injectable()
export class LeaveService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  list(user: any, query: any) {
    const { status, userId, mine } = query;
    const where: any = { user: { organizationId: user.organizationId } };
    const isHr = ['Super Admin', 'Admin', 'HR Manager'].some((r) => (user.roles || []).some((ur: any) => ur.role?.name === r));
    if (mine === 'true' || !isHr) where.userId = user.id;
    else if (userId) where.userId = userId;
    if (status) where.status = status;
    return this.prisma.leaveRequest.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, department: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async apply(data: any, user: any) {
    const days = Math.max(1, Math.ceil((new Date(data.endDate).getTime() - new Date(data.startDate).getTime()) / 86400000) + 1);
    const leave = await this.prisma.leaveRequest.create({
      data: {
        userId: user.id,
        type: data.type || 'casual',
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        days: data.days ? Number(data.days) : days,
        reason: data.reason,
      },
    });
    const hrUsers = await this.notifications.userIdsWithRoles(user.organizationId, HR_ROLES);
    await this.notifications.notifyMany(
      hrUsers.filter((id) => id !== user.id),
      'leave_submitted',
      'Leave request submitted',
      `${user.firstName} ${user.lastName} requested ${leave.days} day(s) of ${leave.type} leave`,
      '/leave',
    );
    return leave;
  }

  async decide(id: string, action: 'approve' | 'reject', user: any) {
    const leave = await this.prisma.leaveRequest.findFirst({
      where: { id, user: { organizationId: user.organizationId } },
      include: { user: { select: { id: true, firstName: true } } },
    });
    if (!leave) throw new NotFoundException('Leave request not found');
    if (leave.status !== 'pending') throw new BadRequestException('Leave already decided');

    const status = action === 'approve' ? 'approved' : 'rejected';
    const updated = await this.prisma.leaveRequest.update({
      where: { id },
      data: { status, approvedBy: user.id, approvedAt: new Date() },
    });
    // Deduct balance on approval
    if (action === 'approve') {
      await this.prisma.employeeProfile.updateMany({
        where: { userId: leave.userId },
        data: { leaveBalance: { decrement: leave.days } },
      });
    }
    await this.notifications.notify(
      leave.userId,
      `leave_${status}`,
      `Leave ${status}`,
      `Your ${leave.type} leave (${leave.days} day(s)) was ${status}`,
      '/leave',
    );
    return updated;
  }

  /**
   * Per-employee leave balance rows: remaining balance (EmployeeProfile.leaveBalance,
   * decremented on approval), all-time approved days, pending request count/days and
   * derived quota (remaining + taken). Admin / Super Admin only.
   */
  async balances(user: any) {
    if (!hasAnyRole(user, PRIVILEGED_ROLES)) {
      throw new ForbiddenException('Only Admin or Super Admin can view team leave balances.');
    }
    const [users, requests] = await Promise.all([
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
          clientProfile: { select: { id: true } },
          employeeProfile: { select: { designation: true, employmentStatus: true, leaveBalance: true } },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      this.prisma.leaveRequest.findMany({
        where: { user: { organizationId: user.organizationId, isActive: true } },
        select: { userId: true, days: true, status: true },
      }),
    ]);
    const statsByUser = new Map<string, { taken: number; pendingRequests: number; pendingDays: number }>();
    for (const request of requests) {
      const stats = statsByUser.get(request.userId) ?? { taken: 0, pendingRequests: 0, pendingDays: 0 };
      if (request.status === 'approved') stats.taken += request.days;
      else if (request.status === 'pending') {
        stats.pendingRequests += 1;
        stats.pendingDays += request.days;
      }
      statsByUser.set(request.userId, stats);
    }
    // Internal staff only — portal clients never appear in leave balances.
    const staff = users.filter((employee) =>
      !employee.clientProfile &&
      !employee.roles.some((ur) => ur.role?.name?.toLowerCase() === 'client'),
    );
    const rows = staff.map((employee) => {
      const stats = statsByUser.get(employee.id) ?? { taken: 0, pendingRequests: 0, pendingDays: 0 };
      const remaining = employee.employeeProfile?.leaveBalance ?? DEFAULT_LEAVE_QUOTA;
      const roleNames = [...new Set(employee.roles.map((ur) => ur.role?.name).filter((n): n is string => !!n))];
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
        quota: remaining + stats.taken,
        taken: stats.taken,
        pendingRequests: stats.pendingRequests,
        pendingDays: stats.pendingDays,
        remaining,
      };
    });
    const departments = [...new Map(rows
      .filter((row) => row.user.department?.id)
      .map((row) => [row.user.department!.id, row.user.department!])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
    const roles = [...new Set(rows.flatMap((row) => row.roles))].sort((a, b) => a.localeCompare(b));
    const summary = {
      totalStaff: rows.length,
      totalQuota: rows.reduce((sum, row) => sum + (row.quota ?? 0), 0),
      totalTaken: rows.reduce((sum, row) => sum + row.taken, 0),
      totalPending: rows.reduce((sum, row) => sum + row.pendingRequests, 0),
      totalRemaining: rows.reduce((sum, row) => sum + (row.remaining ?? 0), 0),
    };
    return { departments, roles, summary, rows };
  }

  /** Compact personal leave summary for the signed-in employee (any role). */
  async mySummary(user: any) {
    const [profile, requests] = await Promise.all([
      this.prisma.employeeProfile.findUnique({
        where: { userId: user.id },
        select: { leaveBalance: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: { userId: user.id },
        select: { days: true, status: true },
      }),
    ]);
    let taken = 0;
    let pendingRequests = 0;
    let pendingDays = 0;
    for (const request of requests) {
      if (request.status === 'approved') taken += request.days;
      else if (request.status === 'pending') {
        pendingRequests += 1;
        pendingDays += request.days;
      }
    }
    const remaining = profile?.leaveBalance ?? DEFAULT_LEAVE_QUOTA;
    return {
      remaining,
      taken,
      pendingRequests,
      pendingDays,
      quota: remaining + taken,
    };
  }

  /** Admin / Super Admin: set an employee's remaining leave balance directly. */
  async setBalance(user: any, userId: string, days: number) {
    if (!hasAnyRole(user, PRIVILEGED_ROLES)) {
      throw new ForbiddenException('Only Admin or Super Admin can update leave balances.');
    }
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      throw new BadRequestException('Leave balance must be a whole number between 0 and 365.');
    }
    const target = await this.prisma.user.findFirst({
      where: { id: userId, organizationId: user.organizationId, isActive: true },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('Employee not found');
    const profile = await this.prisma.employeeProfile.upsert({
      where: { userId: target.id },
      update: { leaveBalance: days },
      create: {
        userId: target.id,
        employeeId: `EMP-${target.id.replace(/-/g, '').slice(0, 12).toUpperCase()}`,
        leaveBalance: days,
      },
    });
    return { userId: target.id, leaveBalance: profile.leaveBalance };
  }

  holidays(organizationId: string) {
    return this.prisma.holiday.findMany({ where: { organizationId }, orderBy: { date: 'asc' } });
  }

  async addHoliday(data: any, organizationId: string) {
    return this.prisma.holiday.create({ data: { name: data.name, date: new Date(data.date), organizationId } });
  }

  async removeHoliday(id: string, organizationId: string) {
    await this.prisma.holiday.deleteMany({ where: { id, organizationId } });
    return { message: 'Holiday removed' };
  }
}

@Controller('leave')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Get()
  list(@Request() req: any, @Query() query: any) {
    return this.leave.list(req.user, query);
  }

  @Post()
  apply(@Body() body: any, @Request() req: any) {
    return this.leave.apply(body, req.user);
  }

  @Post(':id/decide')
  @Roles(...HR_ROLES)
  decide(@Param('id') id: string, @Body() body: { action: 'approve' | 'reject' }, @Request() req: any) {
    return this.leave.decide(id, body.action, req.user);
  }

  @Get('balances')
  balances(@Request() req: any) {
    return this.leave.balances(req.user);
  }

  @Get('my-summary')
  mySummary(@Request() req: any) {
    return this.leave.mySummary(req.user);
  }

  @Patch('balances/:userId')
  setBalance(@Request() req: any, @Param('userId') userId: string, @Body() body: any) {
    return this.leave.setBalance(req.user, userId, Number(body?.leaveBalance));
  }

  @Get('holidays')
  holidays(@Request() req: any) {
    return this.leave.holidays(req.user.organizationId);
  }

  @Post('holidays')
  @Roles(...HR_ROLES)
  addHoliday(@Body() body: any, @Request() req: any) {
    return this.leave.addHoliday(body, req.user.organizationId);
  }

  @Delete('holidays/:id')
  @Roles(...HR_ROLES)
  removeHoliday(@Param('id') id: string, @Request() req: any) {
    return this.leave.removeHoliday(id, req.user.organizationId);
  }
}

@Module({
  controllers: [LeaveController],
  providers: [LeaveService],
})
export class LeaveModule {}
