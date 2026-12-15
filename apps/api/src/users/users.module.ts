import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, PRIVILEGED_ROLES, HR_ROLES, MANAGER_ROLES, hasAnyRole } from '../common/roles';
import { NotificationsService } from '../notifications/notifications.service';
import { MailService } from '../common/mail.service';
import { ClientAccess } from '../common/client-access';

const USER_SELECT = {
  id: true, email: true, firstName: true, lastName: true, isActive: true,
  avatar: true, gender: true, lastLoginAt: true, createdAt: true, departmentId: true, teamId: true,
  approvedAt: true, emailVerified: true,
  hrApprovedAt: true, adminApprovedAt: true, rejectedAt: true, rejectionReason: true,
  projectAccessStatus: true, projectAccessReason: true, projectAccessRequestedAt: true, projectAccessDecidedAt: true,
  department: { select: { id: true, name: true, color: true } },
  roles: { include: { role: { select: { id: true, name: true } } } },
  employeeProfile: true,
};

/** Admin-facing role codes → canonical DB role names. */
const ROLE_ALIASES: Record<string, string> = {
  ADMIN: 'Admin',
  'SUPER_ADMIN': 'Super Admin',
  'SUPER ADMIN': 'Super Admin',
  MANAGER: 'Project Manager',
  'PROJECT_MANAGER': 'Project Manager',
  'PROJECT MANAGER': 'Project Manager',
  HR: 'HR Manager',
  'HR_MANAGER': 'HR Manager',
  'HR MANAGER': 'HR Manager',
  STRATEGIST: 'Strategist',
  EMPLOYEE: 'Employee',
  DEVELOPER: 'Employee',
  CLIENT: 'Client',
};

function resolveRoleName(input: string | undefined | null): string | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  return ROLE_ALIASES[raw.toUpperCase()] ?? ROLE_ALIASES[raw] ?? null;
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private mail: MailService,
  ) {}

  /** Replace a user's roles with exactly one canonical role. */
  private async setUserRole(userId: string, roleName: string) {
    const role = await this.prisma.role.findFirst({ where: { name: roleName } });
    if (!role) throw new BadRequestException(`Unknown role: ${roleName}`);
    await this.prisma.userRole.deleteMany({ where: { userId } });
    await this.prisma.userRole.create({ data: { userId, roleId: role.id } }).catch(() => {});
  }

  async findAll(organizationId: string, query: any) {
    const { departmentId, search, status, role, pending, stage } = query;
    const where: any = { organizationId };
    if (pending === 'true') where.approvedAt = null;
    if (stage === 'hr_pending') {
      where.emailVerified = { not: null };
      where.hrApprovedAt = null;
      where.approvedAt = null;
      where.rejectedAt = null;
    } else if (stage === 'admin_pending') {
      where.hrApprovedAt = { not: null };
      where.approvedAt = null;
      where.rejectedAt = null;
    } else if (stage === 'rejected') {
      where.rejectedAt = { not: null };
    } else if (stage === 'approved') {
      where.approvedAt = { not: null };
    } else if (stage === 'all_pending') {
      where.approvedAt = null;
      where.rejectedAt = null;
    }
    if (departmentId) where.departmentId = departmentId;
    if (status === 'active') where.isActive = true;
    if (status === 'inactive') where.isActive = false;
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (role) where.roles = { some: { role: { name: role } } };
    const users = await this.prisma.user.findMany({ where, select: USER_SELECT, orderBy: { firstName: 'asc' } });
    return users.map((u) => ({ ...u, roleNames: u.roles.map((r) => r.role.name), roles: u.roles }));
  }

  async findOne(id: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId }, select: USER_SELECT });
    if (!user) throw new NotFoundException('User not found');
    return { ...user, roleNames: user.roles.map((r) => r.role.name) };
  }

  async nextEmployeeId() {
    const count = await prismaCount(this.prisma);
    return `DD-${String(count + 1).padStart(3, '0')}`;
    async function prismaCount(prisma: PrismaService) {
      return prisma.employeeProfile.count();
    }
  }

  async create(data: any, actorId: string, organizationId: string) {
    const existing = await this.prisma.user.findUnique({ where: { email: data.email } });
    if (existing) throw new ConflictException('User with this email already exists');
    const passwordHash = await bcrypt.hash(data.password || 'Welcome@123', 10);
    const employeeId = data.employeeId || (await this.nextEmployeeId());

    const user = await this.prisma.user.create({
      data: {
        email: data.email,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        organizationId,
        departmentId: data.departmentId || null,
        teamId: data.teamId || null,
        // Admin-provisioned accounts are pre-verified and pre-approved at both stages
        emailVerified: new Date(),
        approvedAt: new Date(),
        hrApprovedAt: new Date(),
        adminApprovedAt: new Date(),
        employeeProfile: {
          create: {
            employeeId,
            designation: data.designation,
            reportingManager: data.reportingManager,
            dateOfJoining: data.dateOfJoining ? new Date(data.dateOfJoining) : new Date(),
            phone: data.phone,
            employmentStatus: 'active',
          },
        },
        preferences: { create: {} },
      },
      select: USER_SELECT,
    });

    for (const roleName of data.roleNames?.length ? data.roleNames : ['Employee']) {
      const role = await this.prisma.role.findUnique({ where: { name: roleName } });
      if (role) {
        await this.prisma.userRole.create({ data: { userId: user.id, roleId: role.id } }).catch(() => {});
      }
    }

    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'create', resource: 'user', resourceId: user.id, changes: { email: user.email } },
    });
    return this.findOne(user.id, organizationId);
  }

  async update(id: string, data: any, actorId: string, actor: any, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    const isSelf = actorId === id;
    const isHr = hasAnyRole(actor, HR_ROLES);
    if (!isSelf && !isHr) throw new ForbiddenException('Only HR or Admin can edit other users');

    // Non-privileged users can't change roles on anyone but PMs can't grant admin
    if (data.roleNames && !isHr) throw new ForbiddenException('Only Admin/HR can change roles');

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        isActive: data.isActive ?? undefined,
        avatar: data.avatar !== undefined ? data.avatar : undefined,
        departmentId: data.departmentId !== undefined ? data.departmentId : undefined,
        teamId: data.teamId !== undefined ? data.teamId : undefined,
      },
    });

    if (data.profile) {
      const p = data.profile;
      await this.prisma.employeeProfile.upsert({
        where: { userId: id },
        update: {
          designation: p.designation, reportingManager: p.reportingManager,
          dateOfJoining: p.dateOfJoining ? new Date(p.dateOfJoining) : undefined,
          phone: p.phone, address: p.address, emergencyContact: p.emergencyContact,
          employmentStatus: p.employmentStatus, leaveBalance: p.leaveBalance,
          dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth) : undefined, gender: p.gender,
        },
        create: {
          userId: id,
          employeeId: p.employeeId || (await this.nextEmployeeId()),
          designation: p.designation, reportingManager: p.reportingManager,
          phone: p.phone, address: p.address, emergencyContact: p.emergencyContact,
          employmentStatus: p.employmentStatus || 'active', leaveBalance: p.leaveBalance ?? 20,
        },
      });
    }

    if (data.roleNames) {
      // Remove existing non-preserved roles then add new
      const keep = new Set<string>(data.roleNames);
      const current = await this.prisma.userRole.findMany({ where: { userId: id }, include: { role: true } });
      for (const ur of current) {
        if (!keep.has(ur.role.name)) await this.prisma.userRole.delete({ where: { id: ur.id } });
      }
      for (const roleName of keep) {
        const role = await this.prisma.role.findUnique({ where: { name: roleName } });
        if (role && !current.some((ur) => ur.roleId === role.id)) {
          await this.prisma.userRole.create({ data: { userId: id, roleId: role.id } });
        }
      }
    }

    if (data.password) {
      await this.prisma.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(data.password, 10) } });
    }

    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'update', resource: 'user', resourceId: id },
    });
    return this.findOne(id, organizationId);
  }

  /** Stage 1 — HR review of a self-registered account. */
  async hrReview(id: string, approve: boolean, reason: string | undefined, actorId: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.rejectedAt || user.approvedAt) throw new ForbiddenException('This registration is already finalized');

    if (approve) {
      // Approval implies the email is trusted — never block on emailVerified
      if (user.hrApprovedAt) throw new ForbiddenException('HR has already reviewed this registration');
      await this.prisma.user.update({
        where: { id },
        data: { hrApprovedAt: new Date(), emailVerified: user.emailVerified ?? new Date() },
      });
      // Notify admins that the request now awaits admin approval
      const adminIds = await this.notifications.userIdsWithRoles(organizationId, PRIVILEGED_ROLES);
      await this.notifications.notifyMany(
        adminIds.filter((a) => a !== actorId),
        'registration_admin_pending',
        'Registration awaiting admin approval',
        `HR approved "${user.firstName} ${user.lastName}" (${user.email}) — admin approval required`,
        '/employees',
      );
      await this.prisma.auditLog.create({
        data: { organizationId, userId: actorId, action: 'hr_approve', resource: 'user', resourceId: id, changes: { email: user.email } },
      });
      return { id, stage: 'pending_admin' };
    }

    await this.prisma.user.update({
      where: { id },
      data: { rejectedAt: new Date(), rejectionReason: reason?.trim() || 'Rejected by HR', isActive: false },
    });
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'hr_reject', resource: 'user', resourceId: id, changes: { email: user.email, reason } },
    });
    return { id, stage: 'rejected' };
  }

  /** Stage 2 — Admin final approval; activates the account and emails the employee. */
  async adminReview(id: string, approve: boolean, reason: string | undefined, actorId: string, actor: any, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.rejectedAt || user.approvedAt) throw new ForbiddenException('This registration is already finalized');

    if (approve) {
      // Admin may approve directly even if HR hasn't reviewed yet
      const updated = await this.prisma.user.update({
        where: { id },
        data: {
          hrApprovedAt: user.hrApprovedAt ?? new Date(),
          adminApprovedAt: new Date(),
          approvedAt: new Date(),
          isActive: true,
          emailVerified: user.emailVerified ?? new Date(),
        },
      });
      await this.prisma.auditLog.create({
        data: { organizationId, userId: actorId, action: 'admin_approve', resource: 'user', resourceId: id, changes: { email: user.email } },
      });
      await this.notifications.notify(
        user.id,
        'account_approved',
        'Your account is active',
        'Your LOOPLY account has been approved — you can now sign in.',
        '/employee',
      );
      await this.mail.send(
        user.email,
        'Your LOOPLY account is active',
        `Hi ${user.firstName},\n\nYour account has been approved by HR and admin.\nSign in at ${this.mail.appUrl('/login')} with your email and password.`,
      );
      return { id, approvedAt: updated.approvedAt, stage: 'approved' };
    }

    await this.prisma.user.update({
      where: { id },
      data: { rejectedAt: new Date(), rejectionReason: reason?.trim() || 'Rejected by admin', isActive: false },
    });
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'admin_reject', resource: 'user', resourceId: id, changes: { email: user.email, reason } },
    });
    return { id, stage: 'rejected' };
  }

  /** One-step Admin approval with an explicit role assignment.
   *  Accepts role codes (ADMIN/MANAGER/HR/STRATEGIST/EMPLOYEE/CLIENT) or
   *  canonical DB role names; activates the account and notifies the user. */
  async approveWithRole(id: string, roleInput: string | undefined, actorId: string, actor: any, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    const roleName = resolveRoleName(roleInput);
    if (!roleName) throw new BadRequestException('A valid role is required (ADMIN, MANAGER, HR, STRATEGIST, EMPLOYEE, or CLIENT)');

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        hrApprovedAt: user.hrApprovedAt ?? new Date(),
        adminApprovedAt: user.adminApprovedAt ?? new Date(),
        approvedAt: user.approvedAt ?? new Date(),
        isActive: true,
        emailVerified: user.emailVerified ?? new Date(),
        rejectedAt: null,
        rejectionReason: null,
      },
    });
    await this.setUserRole(id, roleName);
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'admin_approve_with_role', resource: 'user', resourceId: id, changes: { email: user.email, role: roleName } },
    });
    await this.notifications.notify(
      user.id,
      'account_approved',
      'Your account is active',
      `Your LOOPLY account has been approved as ${roleName} — you can now sign in.`,
      roleName === 'Client' ? '/client' : '/employee',
    );
    return { id, approvedAt: updated.approvedAt, role: roleName, stage: 'approved' };
  }

  /** Admin changes any user's role at any time (pending or approved). */
  async updateRole(id: string, roleInput: string | undefined, actorId: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
      include: { roles: { include: { role: { select: { name: true } } } } },
    });
    if (!user) throw new NotFoundException('User not found');
    if (id === actorId) throw new ForbiddenException('You cannot change your own role');
    const roleName = resolveRoleName(roleInput);
    if (!roleName) throw new BadRequestException('A valid role is required (ADMIN, MANAGER, HR, STRATEGIST, EMPLOYEE, or CLIENT)');
    const previous = user.roles.map((r) => r.role.name).join(', ') || 'none';
    await this.setUserRole(id, roleName);
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'role_update', resource: 'user', resourceId: id, changes: { email: user.email, from: previous, to: roleName } },
    });
    await this.notifications.notify(
      user.id,
      'role_updated',
      'Your role was updated',
      `An admin changed your LOOPLY role from ${previous} to ${roleName}.`,
      '/employee',
    );
    return { id, role: roleName, previous };
  }

  async deactivate(id: string, actorId: string, organizationId: string) {
    if (id === actorId) throw new ForbiddenException('You cannot deactivate your own account');
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    const updated = await this.prisma.user.update({ where: { id }, data: { isActive: !user.isActive } });
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: updated.isActive ? 'reactivate' : 'deactivate', resource: 'user', resourceId: id },
    });
    return { id, isActive: updated.isActive };
  }

  /** Permanently delete a user. Admin-only. Blocked for self and for the
   *  last remaining Super Admin; users with dependent records must be
   *  deactivated instead. */
  async remove(id: string, actorId: string, actor: any, organizationId: string) {
    if (id === actorId) throw new ForbiddenException('You cannot delete your own account');
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    const isSuperAdmin = user.roles.some((ur) => ur.role.name === 'Super Admin');
    if (isSuperAdmin) {
      const admins = await this.prisma.userRole.findMany({
        where: { role: { name: 'Super Admin' }, user: { organizationId, isActive: true } },
        select: { userId: true },
      });
      if (admins.length <= 1) throw new ForbiddenException('Cannot delete the last Super Admin account');
    }

    try {
      await this.prisma.user.delete({ where: { id } });
    } catch {
      throw new ConflictException('This user has related records and cannot be permanently deleted — deactivate the account instead');
    }
    await this.prisma.auditLog.create({
      data: { organizationId, userId: actorId, action: 'delete', resource: 'user', resourceId: id, changes: { email: user.email } },
    });
    return { message: 'User deleted' };
  }

  async updateAvatar(id: string, avatar: string | null, organizationId: string) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.user.update({ where: { id }, data: { avatar } });
  }

  /** Counts for the registration-requests dashboard. */
  async registrationStats(organizationId: string) {
    const [total, pendingHR, pendingAdmin, rejected, approved] = await Promise.all([
      this.prisma.user.count({ where: { organizationId } }),
      this.prisma.user.count({ where: { organizationId, emailVerified: { not: null }, hrApprovedAt: null, approvedAt: null, rejectedAt: null } }),
      this.prisma.user.count({ where: { organizationId, hrApprovedAt: { not: null }, approvedAt: null, rejectedAt: null } }),
      this.prisma.user.count({ where: { organizationId, rejectedAt: { not: null } } }),
      this.prisma.user.count({ where: { organizationId, approvedAt: { not: null } } }),
    ]);
    return { total, pendingHR, pendingAdmin, rejected, approved };
  }

  /** HR/manager asks Super Admin for Projects visibility on their dashboard. */
  async requestProjectAccess(user: any, reason?: string) {
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        projectAccessStatus: 'pending',
        projectAccessReason: reason || null,
        projectAccessRequestedAt: new Date(),
        projectAccessDecidedAt: null,
      },
      select: { projectAccessStatus: true, projectAccessRequestedAt: true },
    });
    const admins = await this.prisma.userRole.findMany({
      where: { role: { name: 'Super Admin' }, user: { organizationId: user.organizationId, isActive: true } },
      select: { userId: true },
    });
    await this.notifications.notifyMany(
      admins.map((a) => a.userId),
      'hr_project_access_request',
      'HR Project Access Request',
      `${user.firstName} ${user.lastName} (${user.email}) requested access to view Projects on the HR Dashboard${reason ? ` — "${reason}"` : ''}.`,
      '/admin',
    );
    return updated;
  }

  /** Super Admin: list HR project-visibility requests (pending + recent decisions). */
  async projectAccessRequests(organizationId: string) {
    const users = await this.prisma.user.findMany({
      where: { organizationId, projectAccessStatus: { not: null } },
      select: {
        ...USER_SELECT,
        projectAccessStatus: true,
        projectAccessReason: true,
        projectAccessRequestedAt: true,
        projectAccessDecidedAt: true,
      },
      orderBy: { projectAccessRequestedAt: 'desc' },
      take: 50,
    });
    return users
      .map((u) => ({ ...u, roleNames: u.roles.map((r) => r.role.name) }))
      .filter((u) => u.roleNames.includes('HR Manager') || u.projectAccessStatus === 'pending');
  }

  /** Super Admin approves / declines / revokes HR project visibility. */
  async decideProjectAccess(id: string, approve: boolean, reason: string | undefined, actor: any, organizationId: string) {
    const target = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!target) throw new NotFoundException('User not found');
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        projectAccessStatus: approve ? 'approved' : 'rejected',
        projectAccessReason: reason ?? target.projectAccessReason,
        projectAccessDecidedAt: new Date(),
      },
      select: { id: true, firstName: true, lastName: true, email: true, projectAccessStatus: true },
    });
    await this.notifications.notify(
      id,
      'hr_project_access_decision',
      approve ? 'Project access approved' : 'Project access declined',
      approve
        ? 'Super Admin approved your request — the Projects section is now unlocked on your HR Dashboard.'
        : `Super Admin declined your Projects access request${reason ? `: ${reason}` : ''}.`,
      '/hr',
    );
    await this.prisma.auditLog.create({
      data: {
        organizationId,
        userId: actor.id,
        action: approve ? 'hr_project_access_approve' : 'hr_project_access_reject',
        resource: 'user',
        resourceId: id,
        changes: { email: target.email, status: updated.projectAccessStatus },
      },
    });
    return updated;
  }

  rolesList() {
    return this.prisma.role.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, description: true } });
  }

  /** Self-service profile update: display name + gender (drives Hindi voice salutation). */
  async updateMe(userId: string, body: any) {
    const data: { firstName?: string; lastName?: string; gender?: string } = {};
    if (body?.firstName !== undefined) {
      const v = String(body.firstName).trim();
      if (!v) throw new BadRequestException('First name is required');
      data.firstName = v;
    }
    if (body?.lastName !== undefined) data.lastName = String(body.lastName ?? '').trim();
    if (body?.gender !== undefined) {
      const g = String(body.gender ?? '').trim().toUpperCase();
      if (!['MALE', 'FEMALE'].includes(g)) throw new BadRequestException('Gender must be Male or Female');
      data.gender = g;
    }
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to update');
    await this.prisma.user.update({ where: { id: userId }, data });
    return this.me(userId);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { ...USER_SELECT, preferences: true, clientProfile: { select: { id: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    const { clientProfile, ...safeUser } = user;
    const roleNames = user.roles.map((r) => r.role.name);
    const primaryRole =
      roleNames.includes('Client')
        ? 'Client'
        : ['Super Admin', 'Admin', 'Project Manager', 'HR Manager', 'Strategist'].find((r) => roleNames.includes(r)) ??
          roleNames[0] ??
          'Employee';
    const roleCode =
      roleNames.includes('Client') ? 'CLIENT'
      : roleNames.includes('Super Admin') || roleNames.includes('Admin') ? 'ADMIN'
      : roleNames.includes('Project Manager') ? 'MANAGER'
      : roleNames.includes('HR Manager') ? 'HR'
      : roleNames.includes('Strategist') ? 'STRATEGIST'
      : 'EMPLOYEE';
    return {
      ...safeUser,
      clientId: clientProfile?.id ?? null,
      roleNames,
      primaryRole,
      role: roleCode,
    };
  }
}

const avatarUploadInterceptor = FileInterceptor('file', {
  storage: diskStorage({
    destination: (req, file, cb) => {
      const dir = join(process.cwd(), 'uploads', 'avatars');
      mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(/^image\//.test(file.mimetype) ? null : new ForbiddenException('Only image files are allowed'), /^image\//.test(file.mimetype)),
});

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ClientAccess()
  me(@Request() req: any) {
    return this.users.me(req.user.id);
  }

  @Patch('me')
  @ClientAccess()
  updateMe(@Body() body: any, @Request() req: any) {
    return this.users.updateMe(req.user.id, body);
  }

  @Get('roles')
  roles() {
    return this.users.rolesList();
  }

  @Get('registration-stats')
  @Roles(...HR_ROLES, ...MANAGER_ROLES)
  registrationStats(@Request() req: any) {
    return this.users.registrationStats(req.user.organizationId);
  }

  @Get('next-employee-id')
  @Roles(...HR_ROLES, ...MANAGER_ROLES)
  nextEmployeeId() {
    return this.users.nextEmployeeId();
  }

  @Get('project-access-requests')
  @Roles(...PRIVILEGED_ROLES)
  projectAccessRequests(@Request() req: any) {
    return this.users.projectAccessRequests(req.user.organizationId);
  }

  @Get()
  @Roles(...HR_ROLES, ...MANAGER_ROLES)
  findAll(@Request() req: any, @Query() query: any) {
    return this.users.findAll(req.user.organizationId, query);
  }

  @Get(':id')
  @Roles(...HR_ROLES, ...MANAGER_ROLES)
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.users.findOne(id, req.user.organizationId);
  }

  @Post()
  @Roles(...HR_ROLES)
  create(@Body() body: any, @Request() req: any) {
    return this.users.create(body, req.user.id, req.user.organizationId);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.update(id, body, req.user.id, req.user, req.user.organizationId);
  }

  @Post('me/project-access-request')
  @Roles(...HR_ROLES)
  requestProjectAccess(@Body() body: any, @Request() req: any) {
    return this.users.requestProjectAccess(req.user, body?.reason);
  }

  @Post(':id/project-access')
  @Roles(...PRIVILEGED_ROLES)
  decideProjectAccess(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.decideProjectAccess(id, !!body?.approve, body?.reason, req.user, req.user.organizationId);
  }

  @Post(':id/hr-approve')
  @Roles(...HR_ROLES)
  hrApprove(@Param('id') id: string, @Request() req: any) {
    return this.users.hrReview(id, true, undefined, req.user.id, req.user.organizationId);
  }

  @Post(':id/hr-reject')
  @Roles(...HR_ROLES)
  hrReject(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.hrReview(id, false, body?.reason, req.user.id, req.user.organizationId);
  }

  @Post(':id/admin-approve')
  @Roles(...PRIVILEGED_ROLES)
  adminApprove(@Param('id') id: string, @Request() req: any) {
    return this.users.adminReview(id, true, undefined, req.user.id, req.user, req.user.organizationId);
  }

  /** One-step approval with explicit role. */
  @Post(':id/approve')
  @Roles(...PRIVILEGED_ROLES)
  approvePost(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.approveWithRole(id, body?.role, req.user.id, req.user, req.user.organizationId);
  }

  @Patch(':id/approve')
  @Roles(...PRIVILEGED_ROLES)
  approvePatch(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.approveWithRole(id, body?.role, req.user.id, req.user, req.user.organizationId);
  }

  /** Change any user's role. */
  @Post(':id/role')
  @Roles(...PRIVILEGED_ROLES)
  setRolePost(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.updateRole(id, body?.role, req.user.id, req.user.organizationId);
  }

  @Patch(':id/role')
  @Roles(...PRIVILEGED_ROLES)
  setRolePatch(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.updateRole(id, body?.role, req.user.id, req.user.organizationId);
  }

  @Post(':id/admin-reject')
  @Roles(...PRIVILEGED_ROLES)
  adminReject(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.users.adminReview(id, false, body?.reason, req.user.id, req.user, req.user.organizationId);
  }

  @Post(':id/deactivate')
  @Roles(...HR_ROLES)
  deactivate(@Param('id') id: string, @Request() req: any) {
    return this.users.deactivate(id, req.user.id, req.user.organizationId);
  }

  @Delete(':id')
  @Roles(...PRIVILEGED_ROLES)
  remove(@Param('id') id: string, @Request() req: any) {
    return this.users.remove(id, req.user.id, req.user, req.user.organizationId);
  }

  @Post('me/avatar')
  @UseInterceptors(avatarUploadInterceptor)
  async myAvatar(@UploadedFile() file: any, @Request() req: any) {
    if (!file) throw new NotFoundException('No file uploaded');
    const url = `/uploads/avatars/${file.filename}`;
    await this.users.updateAvatar(req.user.id, url, req.user.organizationId);
    return { id: req.user.id, avatar: url };
  }

  @Delete('me/avatar')
  async removeMyAvatar(@Request() req: any) {
    await this.users.updateAvatar(req.user.id, null, req.user.organizationId);
    return { id: req.user.id, avatar: null };
  }

  @Delete(':id/avatar')
  @Roles(...HR_ROLES)
  async removeAvatar(@Param('id') id: string, @Request() req: any) {
    const user = await this.users.findOne(id, req.user.organizationId);
    await this.users.updateAvatar(id, null, req.user.organizationId);
    return { id: user.id, avatar: null };
  }

  @Post(':id/avatar')
  @Roles(...HR_ROLES)
  @UseInterceptors(avatarUploadInterceptor)
  async avatar(@Param('id') id: string, @UploadedFile() file: any, @Request() req: any) {
    if (!file) throw new NotFoundException('No file uploaded');
    const user = await this.users.findOne(id, req.user.organizationId);
    const url = `/uploads/avatars/${file.filename}`;
    await this.users.updateAvatar(id, url, req.user.organizationId);
    return { id: user.id, avatar: url };
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService, MailService],
})
export class UsersModule {}
