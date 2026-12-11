import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, MANAGER_ROLES, PRIVILEGED_ROLES, hasAnyRole } from '../common/roles';
import { projectProgressFromGroups } from '../common/progress';

/** Standard company departments seeded on first use (matched case-insensitively by name). */
const DEFAULT_DEPARTMENTS = [
  { name: 'Business Development', description: 'Sales, leads and new business', color: '#0ea5e9', icon: 'handshake' },
  { name: 'Client Servicing', description: 'Account management & client relations', color: '#8b5cf6', icon: 'users' },
  { name: 'Strategy & Planning', description: 'Research, brand and campaign strategy', color: '#f59e0b', icon: 'compass' },
  { name: 'Creative & Production', description: 'Design, video, copy and content production', color: '#ec4899', icon: 'palette' },
  { name: 'Social Media', description: 'Content, publishing and community management', color: '#f97316', icon: 'megaphone' },
  { name: 'Performance Marketing', description: 'Paid campaigns, media buying and growth', color: '#eab308', icon: 'target' },
  { name: 'Web & Technology', description: 'Websites, development and digital solutions', color: '#3b82f6', icon: 'code' },
  { name: 'SEO & Content', description: 'Organic growth, SEO and content marketing', color: '#14b8a6', icon: 'search' },
  { name: 'Influencer Marketing', description: 'Creator partnerships, UGC and campaigns', color: '#d946ef', icon: 'sparkles' },
  { name: 'Operations & Project Management', description: 'Delivery, timelines, resources and QA', color: '#6366f1', icon: 'kanban' },
  { name: 'Finance & Administration', description: 'Accounts, billing, HR and administration', color: '#64748b', icon: 'briefcase' },
];

@Injectable()
export class DepartmentsService {
  constructor(private prisma: PrismaService) {}

  findAll(organizationId: string, includeArchived = false) {
    return this.prisma.department.findMany({
      where: { organizationId, ...(includeArchived ? {} : { isArchived: false }) },
      include: {
        head: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, employeeProfile: { select: { designation: true } } } },
        parent: { select: { id: true, name: true, color: true } },
        children: { select: { id: true, name: true, color: true, isArchived: true }, orderBy: { sortOrder: 'asc' } },
        _count: { select: { members: true, tasks: true, projects: true } },
        teams: {
          include: {
            lead: { select: { id: true, firstName: true, lastName: true } },
            _count: { select: { members: true } },
          },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(id: string, organizationId: string) {
    const dept = await this.prisma.department.findFirst({
      where: { id, organizationId },
      include: {
        head: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true, employeeProfile: { select: { designation: true } } } },
        parent: { select: { id: true, name: true, color: true } },
        children: {
          where: { isArchived: false },
          select: {
            id: true, name: true, color: true, description: true,
            head: { select: { id: true, firstName: true, lastName: true } },
            _count: { select: { members: true, projects: true } },
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        members: {
          where: { isActive: true },
          select: {
            id: true, firstName: true, lastName: true, email: true,
            employeeProfile: { select: { designation: true, employeeId: true } },
            roles: { select: { role: { select: { name: true } } } },
          },
        },
        teams: { include: { lead: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { members: true } } } },
        projects: {
          select: {
            id: true, name: true, status: true, progress: true, deadline: true,
            clientName: true, client: { select: { name: true } },
          },
        },
      },
    });
    if (!dept) throw new NotFoundException('Department not found');
    // Project progress is derived live from task statuses
    const projectIds = dept.projects.map((p) => p.id);
    const groups = projectIds.length
      ? await this.prisma.task.groupBy({
          by: ['projectId', 'status'],
          where: { projectId: { in: projectIds } },
          _count: { _all: true },
        })
      : [];
    const byProject = new Map<string, typeof groups>();
    for (const g of groups) {
      if (!g.projectId) continue;
      const rows = byProject.get(g.projectId) ?? [];
      rows.push(g);
      byProject.set(g.projectId, rows);
    }
    return {
      ...dept,
      projects: dept.projects.map((p) => ({
        ...p,
        progress: projectProgressFromGroups(byProject.get(p.id) ?? []),
      })),
    };
  }

  async stats(id: string, organizationId: string) {
    const now = new Date();
    const base = { departmentId: id, project: { organizationId } };
    const [total, byStatus, overdue, pendingApprovals] = await Promise.all([
      this.prisma.task.count({ where: base }),
      this.prisma.task.groupBy({ by: ['status'], where: base, _count: true }),
      this.prisma.task.count({ where: { ...base, deadline: { lt: now }, status: { notIn: ['completed', 'cancelled', 'approved'] } } }),
      this.prisma.task.count({ where: { ...base, status: 'in_review' } }),
    ]);
    const members = await this.prisma.user.count({ where: { departmentId: id, organizationId, isActive: true } });
    const workload = await this.prisma.user.findMany({
      where: { departmentId: id, organizationId, isActive: true },
      select: {
        id: true, firstName: true, lastName: true,
        _count: { select: { tasks: { where: { task: { status: { notIn: ['completed', 'cancelled'] } } } } } },
      },
    });
    return { total, byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])), overdue, pendingApprovals, members, workload };
  }

  /** Walk up the parent chain; throws if `parentId` would create a cycle. */
  private async assertAcyclic(id: string, parentId: string | null, organizationId: string) {
    if (!parentId) return;
    if (parentId === id) throw new BadRequestException('A department cannot be its own parent');
    const parent = await this.prisma.department.findFirst({ where: { id: parentId, organizationId } });
    if (!parent) throw new NotFoundException('Parent department not found');
    let cursor: string | null = parent.parentId;
    for (let i = 0; i < 25 && cursor; i++) {
      if (cursor === id) throw new BadRequestException('Cannot move a department under its own sub-department');
      const next = await this.prisma.department.findUnique({ where: { id: cursor }, select: { parentId: true } });
      cursor = next?.parentId ?? null;
    }
  }

  async create(data: any, userId: string, organizationId: string) {
    await this.assertAcyclic('new', data.parentId ?? null, organizationId);
    const dept = await this.prisma.department.create({
      data: {
        name: data.name,
        code: data.code,
        description: data.description,
        color: data.color,
        icon: data.icon || null,
        headId: data.headId || null,
        parentId: data.parentId || null,
        sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
        organizationId,
      },
    });
    await this.audit(organizationId, userId, 'create', dept.id, { dept });
    return dept;
  }

  async update(id: string, data: any, userId: string, organizationId: string) {
    const dept = await this.prisma.department.findFirst({ where: { id, organizationId } });
    if (!dept) throw new NotFoundException('Department not found');
    if (data.parentId !== undefined) await this.assertAcyclic(id, data.parentId || null, organizationId);
    const updated = await this.prisma.department.update({
      where: { id },
      data: {
        name: data.name,
        code: data.code,
        description: data.description,
        color: data.color,
        icon: data.icon !== undefined ? data.icon || null : undefined,
        headId: data.headId !== undefined ? data.headId || null : undefined,
        parentId: data.parentId !== undefined ? data.parentId || null : undefined,
        sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
      },
    });
    await this.audit(organizationId, userId, 'update', id, { before: dept, after: updated });
    return updated;
  }

  /** Bulk hierarchy reorder: [{ id, parentId?, sortOrder? }] */
  async reorganize(items: { id: string; parentId?: string | null; sortOrder?: number }[], userId: string, organizationId: string) {
    if (!Array.isArray(items) || !items.length) throw new BadRequestException('items required');
    // Reject any parent change that would create a circular hierarchy.
    const existing = await this.prisma.department.findMany({ where: { organizationId }, select: { id: true, parentId: true } });
    const byId = new Map(existing.map((d) => [d.id, d.parentId]));
    const proposed = new Map(items.filter((i) => i.parentId !== undefined).map((i) => [i.id, i.parentId ?? null]));
    const parentOf = (id: string): string | null => (proposed.has(id) ? proposed.get(id)! : byId.get(id) ?? null);
    for (const it of items) {
      let cursor = parentOf(it.id);
      for (let i = 0; i < 50 && cursor; i++) {
        if (cursor === it.id) throw new BadRequestException('Reorganize would create a circular hierarchy');
        cursor = parentOf(cursor);
      }
    }
    await this.prisma.$transaction(
      items.map((it) =>
        this.prisma.department.updateMany({
          where: { id: it.id, organizationId },
          data: {
            ...(it.parentId !== undefined ? { parentId: it.parentId || null } : {}),
            ...(typeof it.sortOrder === 'number' ? { sortOrder: it.sortOrder } : {}),
          },
        }),
      ),
    );
    await this.prisma.auditLog.create({
      data: { organizationId, userId, action: 'reorganize', resource: 'department', resourceId: 'bulk', changes: { count: items.length } },
    });
    return this.findAll(organizationId, true);
  }

  async archive(id: string, userId: string, organizationId: string) {
    const dept = await this.prisma.department.findFirst({ where: { id, organizationId } });
    if (!dept) throw new NotFoundException('Department not found');
    const updated = await this.prisma.department.update({ where: { id }, data: { isArchived: !dept.isArchived } });
    await this.audit(organizationId, userId, updated.isArchived ? 'archive' : 'unarchive', id, {});
    return updated;
  }

  async remove(id: string, userId: string, organizationId: string) {
    const dept = await this.prisma.department.findFirst({ where: { id, organizationId } });
    if (!dept) throw new NotFoundException('Department not found');
    const taskCount = await this.prisma.task.count({ where: { departmentId: id } });
    const memberCount = await this.prisma.user.count({ where: { departmentId: id } });
    if (taskCount > 0 || memberCount > 0) {
      throw new ForbiddenException('Department has members or tasks — archive it instead');
    }
    await this.prisma.department.delete({ where: { id } });
    await this.audit(organizationId, userId, 'delete', id, { dept });
    return { message: 'Department deleted' };
  }

  async createTeam(departmentId: string, data: any, userId: string, organizationId: string) {
    const dept = await this.prisma.department.findFirst({ where: { id: departmentId, organizationId } });
    if (!dept) throw new NotFoundException('Department not found');
    if (data.leadId) {
      const lead = await this.prisma.user.findFirst({ where: { id: data.leadId, organizationId, isActive: true } });
      if (!lead) throw new ForbiddenException('Invalid team lead');
    }
    const team = await this.prisma.team.create({
      data: { name: data.name, departmentId, leadId: data.leadId || null, organizationId },
      include: { lead: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { members: true } } },
    });
    await this.prisma.auditLog.create({
      data: { organizationId, userId, action: 'create', resource: 'team', resourceId: team.id, changes: { name: team.name, departmentId } },
    });
    return team;
  }

  async updateTeam(teamId: string, data: any, userId: string, organizationId: string) {
    const team = await this.prisma.team.findFirst({ where: { id: teamId, organizationId } });
    if (!team) throw new NotFoundException('Team not found');

    if (data.leadId) {
      const lead = await this.prisma.user.findFirst({ where: { id: data.leadId, organizationId, isActive: true } });
      if (!lead) throw new ForbiddenException('Invalid team lead');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.team.update({
        where: { id: teamId },
        data: {
          name: data.name ?? undefined,
          leadId: data.leadId !== undefined ? data.leadId || null : undefined,
        },
        include: { lead: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { members: true } } },
      });

      // Member assignment: set/clear teamId on the given users (org-scoped)
      if (Array.isArray(data.memberIds)) {
        const valid = await tx.user.findMany({
          where: { id: { in: data.memberIds }, organizationId },
          select: { id: true },
        });
        const validIds = valid.map((u) => u.id);
        await tx.user.updateMany({ where: { teamId: teamId }, data: { teamId: null } });
        if (validIds.length) {
          await tx.user.updateMany({ where: { id: { in: validIds } }, data: { teamId } });
        }
      }
      return t;
    });

    await this.prisma.auditLog.create({
      data: { organizationId, userId, action: 'update', resource: 'team', resourceId: teamId, changes: { name: updated.name } },
    });
    return updated;
  }

  async deleteTeam(teamId: string, userId: string, organizationId: string) {
    const team = await this.prisma.team.findFirst({ where: { id: teamId, organizationId } });
    if (!team) throw new NotFoundException('Team not found');
    await this.prisma.$transaction([
      this.prisma.user.updateMany({ where: { teamId }, data: { teamId: null } }),
      this.prisma.team.delete({ where: { id: teamId } }),
    ]);
    await this.prisma.auditLog.create({
      data: { organizationId, userId, action: 'delete', resource: 'team', resourceId: teamId, changes: { name: team.name } },
    });
    return { message: 'Team deleted' };
  }

  /** Idempotently create the standard company departments when missing. */
  async seedDefaults(organizationId: string) {
    const existing = await this.prisma.department.findMany({
      where: { organizationId },
      select: { name: true },
    });
    const have = new Set(existing.map((d) => d.name.toLowerCase()));
    const maxOrder = await this.prisma.department.aggregate({ where: { organizationId }, _max: { sortOrder: true } });
    let order = (maxOrder._max.sortOrder ?? -1) + 1;
    const missing = DEFAULT_DEPARTMENTS.filter((d) => !have.has(d.name.toLowerCase()));
    for (const d of missing) {
      await this.prisma.department.create({
        data: {
          name: d.name,
          description: d.description,
          color: d.color,
          icon: d.icon,
          sortOrder: order++,
          organizationId,
        },
      });
    }
    return { created: missing.length };
  }

  private audit(organizationId: string, userId: string, action: string, resourceId: string, changes: any) {
    return this.prisma.auditLog.create({
      data: { organizationId, userId, action, resource: 'department', resourceId, changes },
    });
  }
}

@Controller('departments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  findAll(@Request() req: any, @Query('includeArchived') includeArchived?: string) {
    return this.departments.findAll(req.user.organizationId, includeArchived === 'true');
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.departments.findOne(id, req.user.organizationId);
  }

  @Get(':id/stats')
  stats(@Param('id') id: string, @Request() req: any) {
    return this.departments.stats(id, req.user.organizationId);
  }

  @Post()
  @Roles(...PRIVILEGED_ROLES)
  create(@Body() body: any, @Request() req: any) {
    return this.departments.create(body, req.user.id, req.user.organizationId);
  }

  @Put(':id')
  @Roles(...PRIVILEGED_ROLES)
  update(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.departments.update(id, body, req.user.id, req.user.organizationId);
  }

  @Post('seed-defaults')
  @Roles(...PRIVILEGED_ROLES)
  seedDefaults(@Request() req: any) {
    return this.departments.seedDefaults(req.user.organizationId);
  }

  @Post('reorganize')
  @Roles(...PRIVILEGED_ROLES)
  reorganize(@Body() body: any, @Request() req: any) {
    return this.departments.reorganize(body?.items ?? [], req.user.id, req.user.organizationId);
  }

  @Post(':id/archive')
  @Roles(...PRIVILEGED_ROLES)
  archive(@Param('id') id: string, @Request() req: any) {
    return this.departments.archive(id, req.user.id, req.user.organizationId);
  }

  @Delete(':id')
  @Roles(...PRIVILEGED_ROLES)
  remove(@Param('id') id: string, @Request() req: any) {
    return this.departments.remove(id, req.user.id, req.user.organizationId);
  }

  // ---- Teams ----

  @Post(':id/teams')
  @Roles(...PRIVILEGED_ROLES)
  createTeam(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.departments.createTeam(id, body, req.user.id, req.user.organizationId);
  }

  @Put('teams/:teamId')
  @Roles(...PRIVILEGED_ROLES)
  updateTeam(@Param('teamId') teamId: string, @Body() body: any, @Request() req: any) {
    return this.departments.updateTeam(teamId, body, req.user.id, req.user.organizationId);
  }

  @Delete('teams/:teamId')
  @Roles(...PRIVILEGED_ROLES)
  deleteTeam(@Param('teamId') teamId: string, @Request() req: any) {
    return this.departments.deleteTeam(teamId, req.user.id, req.user.organizationId);
  }
}

@Module({
  controllers: [DepartmentsController],
  providers: [DepartmentsService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
