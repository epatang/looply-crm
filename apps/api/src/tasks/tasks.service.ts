import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { hasAnyRole, MANAGER_ROLES, PRIVILEGED_ROLES } from '../common/roles';
import { taskProgress } from '../common/progress';
import { smartMatch, candidateFromUser, isManagerCandidate } from '../common/auto-assign';

const ASSIGNEE_INCLUDE = {
  assignees: {
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          employeeProfile: { select: { designation: true } },
          roles: { include: { role: { select: { name: true } } } },
        },
      },
    },
  },
  project: { select: { id: true, name: true, organizationId: true } },
  department: { select: { id: true, name: true, color: true } },
};

const VALID_STATUSES = ['todo', 'in_progress', 'on_hold', 'in_review', 'changes_requested', 'approved', 'completed', 'cancelled'];

const TASK_CREATE_FIELDS = new Set([
  'title', 'description', 'status', 'priority', 'category', 'taskType',
  'clientApprovalRequired', 'approvalChain', 'requiresApproval', 'clientVisible',
  'startDate', 'deadline', 'estimatedHours', 'projectId', 'departmentId',
  'moduleId', 'isIndividual', 'isSelfTask', 'approverId', 'workNote', 'deliverableUrl',
  'isRecurring', 'recurrenceRule', 'recurrenceEndDate',
]);

/** Compact user payload for peer-assignment rows (real avatars + role badges). */
const PEER_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  avatar: true,
  roles: { include: { role: { select: { name: true } } } },
};

function peerUser(u: any) {
  if (!u) return null;
  const roleNames = (u.roles ?? []).map((r: any) => r.role?.name).filter(Boolean);
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
    avatar: u.avatar ?? null,
    roleNames,
    role: roleNames.find((r: string) => r !== 'Client') ?? roleNames[0] ?? 'Member',
  };
}

function isAdminRoleNames(roleNames: string[]) {
  return roleNames.includes('Admin') || roleNames.includes('Super Admin');
}

const RECURRENCE_RULES = new Set(['DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY']);

/** Advance a deadline by one recurrence step, preserving the time-of-day. */
function advanceRecurrence(from: Date, rule?: string | null): Date {
  const d = new Date(from);
  if (rule === 'WEEKDAYS') {
    do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
  } else if (rule === 'WEEKLY') {
    d.setDate(d.getDate() + 7);
  } else if (rule === 'MONTHLY') {
    const day = d.getDate();
    d.setMonth(d.getMonth() + 1);
    if (d.getDate() !== day) d.setDate(0); // clamp e.g. Jan 31 → Feb 28
  } else {
    d.setDate(d.getDate() + 1); // DAILY (and safe default)
  }
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

/**
 * Configurable task-type workflow engine.
 * `creativeStage` on the task stores the index of the CURRENT pipeline step.
 * Each step maps to a task status; the final step always completes the task.
 */
export interface WorkflowStep {
  key: string;
  label: string;
  status: string;
  client?: boolean;
  final?: boolean;
}

const TASK_WORKFLOWS: Record<string, { label: string; steps: WorkflowStep[] }> = {
  general: {
    label: 'General Task',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  manager_reviewed: {
    label: 'Manager-Reviewed',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  creative: {
    label: 'Creative Task',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  social: {
    label: 'Social Media Posting',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
      { key: 'published', label: 'Published', status: 'completed', final: true },
    ],
  },
  research: {
    label: 'Research Task',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  sales: {
    label: 'Sales Task',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  operations: {
    label: 'Operations Task',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'done', label: 'Completed', status: 'completed', final: true },
    ],
  },
  client_deliverable: {
    label: 'Client Deliverable',
    steps: [
      { key: 'work', label: 'In Progress', status: 'in_progress' },
      { key: 'submitted', label: 'Submitted', status: 'in_review' },
      { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
      { key: 'client', label: 'Client Approval', status: 'client_review', client: true },
      { key: 'delivered', label: 'Delivered', status: 'completed', final: true },
    ],
  },
};

export function taskWorkflow(task: { taskType?: string | null; clientApprovalRequired?: boolean | null; approvalChain?: boolean | null; requiresApproval?: boolean | null }): { key: string; label: string; steps: WorkflowStep[] } {
  const type = task.taskType && TASK_WORKFLOWS[task.taskType] ? task.taskType : 'general';
  const def = TASK_WORKFLOWS[type];
  let steps = def.steps;
  // Sales tasks skip the review stages entirely unless approval is toggled on
  if (type === 'sales' && !task.requiresApproval) {
    steps = steps.filter((s) => s.key === 'work' || s.final);
  }
  // Optional Strategist → Admin chain: insert a Strategist Review step before Admin Review
  if (task.approvalChain && type !== 'general' && steps.some((s) => s.key === 'admin_review')) {
    const idx = steps.findIndex((s) => s.key === 'admin_review');
    steps = [...steps.slice(0, idx), { key: 'strat_review', label: 'Strategist Review', status: 'in_review' }, ...steps.slice(idx)];
  }
  return { key: type, label: def.label, steps };
}

@Injectable()
export class TasksService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  private async generateTaskNumber(): Promise<string> {
    const count = await this.prisma.task.count();
    return `DD-${String(count + 1).padStart(4, '0')}`;
  }

  private isManager(user: any) {
    return hasAnyRole(user, MANAGER_ROLES);
  }

  private isAdmin(user: any) {
    return hasAnyRole(user, PRIVILEGED_ROLES);
  }

  private isStrategist(user: any) {
    return hasAnyRole(user, ['Strategist']);
  }

  private isAssignee(task: any, userId: string) {
    return task.assignees?.some((a: any) => a.userId === userId);
  }

  /**
   * Private 1-on-1 tasks (isIndividual) are visible ONLY to Admin/Super Admin,
   * the assigned person, or the creator — never to other employees, strategists,
   * or managers, regardless of department.
   */
  private canSeeIndividual(task: any, user: any) {
    if (this.isAdmin(user) || task.createdById === user.id) return true;
    return this.isAssignee(task, user.id);
  }

  private assertIndividualAccess(task: any, user: any) {
    if (task.isIndividual && !this.canSeeIndividual(task, user)) {
      throw new ForbiddenException('This is a private task — only Admin and the assigned person can access it');
    }
  }

  private async getTask(id: string, organizationId: string, user?: any) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: { project: true, assignees: true },
    });
    if (!task) throw new NotFoundException('Task not found');
    if (task.project && task.project.organizationId !== organizationId) {
      throw new ForbiddenException('Access denied');
    }
    if (user) this.assertIndividualAccess(task, user);
    return task;
  }

  private async changeStatus(taskId: string, fromStatus: string, toStatus: string, userId: string, extra: any = {}) {
    await this.prisma.taskStatusHistory.create({
      data: { taskId, fromStatus, toStatus, changedBy: userId },
    });
    return this.prisma.task.update({
      where: { id: taskId },
      data: {
        status: toStatus,
        progress: taskProgress(toStatus),
        ...(toStatus === 'completed' ? { isOverdue: false } : {}),
        ...extra,
      },
      include: ASSIGNEE_INCLUDE,
    });
  }

  /**
   * Automatic overdue carry-forward: any task whose deadline is before today and
   * is not finished is flagged isOverdue, escalated to Urgent, and managers/admins
   * are notified. Runs on task-list loads so it fires daily/on-load.
   */
  private async escalateOverdue(user: any) {
    const organizationId = user.organizationId;
    if (!organizationId) return;
    const manager = this.isManager(user);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const overdue = await this.prisma.task.findMany({
      where: {
        organizationId,
        isOverdue: false,
        deadline: { lt: startOfToday },
        status: { notIn: ['completed', 'cancelled', 'approved'] },
        ...(manager ? {} : { assignees: { some: { userId: user.id } } }),
      },
      include: {
        assignees: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
      take: 200,
    });
    if (!overdue.length) return;

    const managerIds = await this.notifications.userIdsWithRoles(organizationId, MANAGER_ROLES);
    const adminIds = await this.notifications.userIdsWithRoles(organizationId, PRIVILEGED_ROLES);
    const now = new Date();
    for (const task of overdue) {
      await this.prisma.task.update({
        where: { id: task.id },
        data: { isOverdue: true, priority: 'urgent', carriedForwardAt: task.carriedForwardAt ?? now },
      });
      const who =
        task.assignees?.map((a) => `${a.user.firstName} ${a.user.lastName}`.trim()).filter(Boolean).join(', ') ||
        'unassigned';
      // Private 1-on-1 tasks must not leak titles/links to unrelated managers —
      // notify only Admins, the assignee(s), and the creator.
      const recipients = task.isIndividual
        ? [...new Set([...(adminIds ?? []), task.createdById, ...(task.assignees ?? []).map((a: any) => a.userId)].filter(Boolean))]
        : managerIds;
      await this.notifications.notifyMany(
        recipients,
        'task_overdue_escalated',
        'Overdue Task Escalated',
        `Overdue Task Escalated: ${task.title} assigned to ${who}`,
        `/tasks/${task.id}`,
      );
    }
  }

  /**
   * Smart role auto-assign: match the task to the best employee by
   * designation/role/department keywords, least-loaded wins. Project tasks
   * prefer the project's team members; standalone tasks use all active staff.
   */
  private async smartAssigneeFor(dto: CreateTaskDto, organizationId: string): Promise<string | null> {
    let candidates: { id: string; text: string; load?: number }[] = [];

    // Project tasks prefer the project team — but if the team has fewer than
    // 2 non-manager members, top up with all active staff so execution tasks
    // still spread across employees instead of landing 100% on the PM.
    const staffSelect = {
      id: true,
      roles: { include: { role: { select: { name: true } } } },
      department: { select: { name: true } },
      employeeProfile: { select: { designation: true } },
    } as const;
    const orgUsers = () =>
      this.prisma.user.findMany({
        where: { organizationId, isActive: true },
        select: staffSelect,
        take: 200,
      });

    if (dto.projectId) {
      const members = await this.prisma.projectMember.findMany({
        where: { projectId: dto.projectId },
        include: { user: { select: staffSelect } },
      });
      candidates = members.map((m) => candidateFromUser(m.user, m.role));
      const execCount = candidates.filter((c) => !isManagerCandidate(c)).length;
      if (execCount < 2) {
        const seen = new Set(candidates.map((c) => c.id));
        const extra = (await orgUsers()).filter((u) => !seen.has(u.id));
        candidates = [...candidates, ...extra.map((u) => candidateFromUser(u))];
      }
    }

    if (!candidates.length) {
      const users = await orgUsers();
      candidates = users.map((u) => candidateFromUser(u));
    }
    if (!candidates.length) return null;

    // Load = open (non-done) task count per candidate for balance
    const loads = await this.prisma.taskAssignee.groupBy({
      by: ['userId'],
      where: {
        userId: { in: candidates.map((c) => c.id) },
        task: { status: { notIn: ['completed', 'approved', 'cancelled'] } },
      },
      _count: { _all: true },
    });
    const loadMap = new Map(loads.map((l) => [l.userId, l._count._all]));
    for (const c of candidates) c.load = loadMap.get(c.id) ?? 0;

    const match = smartMatch(`${dto.title} ${dto.description ?? ''} ${dto.category ?? ''}`, candidates);
    return match?.candidateId ?? null;
  }

  async create(dto: CreateTaskDto & { assigneeIds?: string[] }, user: any) {
    const organizationId = user.organizationId;
    if (dto.projectId) {
      const project = await this.prisma.project.findUnique({ where: { id: dto.projectId } });
      if (!project || project.organizationId !== organizationId) {
        throw new ForbiddenException('Invalid project or access denied');
      }
    }
    if (dto.departmentId) {
      const dept = await this.prisma.department.findFirst({ where: { id: dto.departmentId, organizationId } });
      if (!dept) throw new ForbiddenException('Invalid department');
    }

    const { assigneeIds, dayOffset } = dto;
    const fields: any = {};
    for (const key of TASK_CREATE_FIELDS) {
      const value = (dto as any)[key];
      if (value !== undefined) fields[key] = value;
    }
    // Recurrence requires a rule; a valid rule implies the task is recurring.
    if (!fields.recurrenceRule) {
      fields.isRecurring = false;
      fields.recurrenceEndDate = null;
    } else {
      fields.isRecurring = true;
    }
    // Day-offset tasks auto-compute their due date from the start date
    let deadline = fields.deadline;
    if (dayOffset && fields.startDate) {
      const start = new Date(fields.startDate);
      start.setDate(start.getDate() + dayOffset - 1);
      deadline = start.toISOString();
    }
    // Standalone tasks must have a deadline (project-cycle tasks inherit schedules)
    const standalone = dto.isIndividual === true || !dto.projectId;
    if (standalone && !deadline) {
      throw new BadRequestException('Deadline is required');
    }
    const task = await this.prisma.task.create({
      data: {
        ...fields,
        deadline,
        dayOffset: dayOffset ?? null,
        progress: taskProgress(fields.status ?? 'todo'),
        isIndividual: dto.isIndividual === true,
        organizationId,
        taskNumber: await this.generateTaskNumber(),
        createdById: user.id,
      },
      include: ASSIGNEE_INCLUDE,
    });

    // Zero-manual mode: no assignees picked → smart role auto-assign
    let effectiveAssigneeIds = assigneeIds;
    if (!effectiveAssigneeIds?.length) {
      const autoId = await this.smartAssigneeFor(dto, organizationId).catch(() => null);
      if (autoId) effectiveAssigneeIds = [autoId];
    }

    // Any active org member may be assigned — validated against the org directory
    // so tasks can never be assigned to users outside the organization.
    if (effectiveAssigneeIds?.length) {
      const valid = await this.prisma.user.findMany({
        where: { organizationId, isActive: true, id: { in: effectiveAssigneeIds } },
        select: { id: true },
      });
      const allowed = new Set(valid.map((u) => u.id));
      effectiveAssigneeIds = effectiveAssigneeIds.filter((id) => allowed.has(id));
    }

    if (effectiveAssigneeIds?.length) {
      await this.prisma.taskAssignee.createMany({
        data: effectiveAssigneeIds.map((userId) => ({ taskId: task.id, userId })),
        skipDuplicates: true,
      });
      await this.notifications.notifyMany(
        effectiveAssigneeIds.filter((id) => id !== user.id),
        'task_assigned',
        'New Task Assigned',
        `"${task.title}"${task.projectId ? ' • Project task' : ''} • Due ${task.deadline ? new Date(task.deadline).toLocaleDateString() : '—'}`,
        `/tasks/${task.id}`,
        { taskId: task.id, ...(task.projectId ? { projectId: task.projectId } : {}) },
      );
    }

    // Notify the designated approver (approval queue beyond the bell)
    if (fields.approverId && fields.approverId !== user.id) {
      await this.notifications
        .notify(
          fields.approverId,
          'approval_request',
          'Approval requested',
          `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || 'A teammate' +
            ` asked you to approve "${task.title}"${task.category ? ` (${task.category})` : ''}` +
            `${task.deadline ? ` • Due ${new Date(task.deadline).toLocaleDateString()}` : ''}`,
          `/tasks/${task.id}`,
        )
        .catch(() => {});
    }

    await this.prisma.auditLog.create({
      data: { organizationId, userId: user.id, action: 'create', resource: 'task', resourceId: task.id, changes: { title: task.title } },
    });

    return this.findOne(task.id, organizationId);
  }

  /**
   * Recurring-task materializer: for every recurrence series, walks forward from
   * the latest occurrence and creates the next task whenever its deadline has
   * arrived (<= end of today) and the series hasn't passed recurrenceEndDate.
   * Runs on task-list loads — no cron needed, and the deadline-equality check
   * makes re-runs idempotent (never duplicates an occurrence for the same date).
   */
  private async materializeRecurring(organizationId: string) {
    const recurring = await this.prisma.task.findMany({
      where: {
        organizationId,
        isRecurring: true,
        recurrenceRule: { in: [...RECURRENCE_RULES] },
      },
      include: { assignees: { select: { userId: true } } },
      orderBy: { deadline: 'asc' },
      take: 500,
    });
    if (!recurring.length) return;

    // Group occurrences into series — root task has parentTaskId null, every
    // spawned copy points back at the root id.
    const series = new Map<string, any[]>();
    for (const t of recurring) {
      const key = t.parentTaskId ?? t.id;
      const list = series.get(key) ?? [];
      list.push(t);
      series.set(key, list);
    }

    const todayEnd = endOfDay(new Date());
    for (const [seriesKey, tasks] of series) {
      tasks.sort((a, b) => new Date(a.deadline ?? 0).getTime() - new Date(b.deadline ?? 0).getTime());
      let latest = tasks[tasks.length - 1];
      for (let guard = 0; guard < 62 && latest?.deadline; guard += 1) {
        const next = advanceRecurrence(new Date(latest.deadline), latest.recurrenceRule);
        if (latest.recurrenceEndDate && next > endOfDay(latest.recurrenceEndDate)) break;
        if (next > todayEnd) break;
        // Same series already has an occurrence at this exact deadline → stop.
        if (tasks.some((t) => t.deadline && new Date(t.deadline).getTime() === next.getTime())) break;

        const assigneeIds = latest.assignees.map((a: any) => a.userId);
        const created = await this.prisma.task.create({
          data: {
            title: latest.title,
            description: latest.description,
            status: 'todo',
            priority: latest.priority,
            category: latest.category,
            taskType: latest.taskType,
            clientApprovalRequired: latest.clientApprovalRequired,
            approvalChain: latest.approvalChain,
            requiresApproval: latest.requiresApproval,
            clientVisible: latest.clientVisible,
            estimatedHours: latest.estimatedHours,
            projectId: latest.projectId,
            departmentId: latest.departmentId,
            moduleId: latest.moduleId,
            isIndividual: latest.isIndividual,
            isSelfTask: latest.isSelfTask,
            approverId: latest.approverId,
            startDate: next,
            deadline: next,
            progress: taskProgress('todo'),
            isRecurring: true,
            recurrenceRule: latest.recurrenceRule,
            recurrenceEndDate: latest.recurrenceEndDate,
            parentTaskId: seriesKey,
            organizationId,
            taskNumber: await this.generateTaskNumber(),
            createdById: latest.createdById,
          },
        });
        if (assigneeIds.length) {
          await this.prisma.taskAssignee.createMany({
            data: assigneeIds.map((userId: string) => ({ taskId: created.id, userId })),
            skipDuplicates: true,
          });
          await this.notifications.notifyMany(
            assigneeIds.filter((id: string) => id !== latest.createdById),
            'task_assigned',
            'Recurring task spawned',
            `"${created.title}" repeats ${String(latest.recurrenceRule ?? '').toLowerCase()} — new occurrence due ${next.toLocaleDateString()}`,
            `/tasks/${created.id}`,
            { taskId: created.id, ...(created.projectId ? { projectId: created.projectId } : {}) },
          ).catch(() => {});
        }
        tasks.push({ ...created, deadline: next, assignees: latest.assignees });
        latest = tasks[tasks.length - 1];
      }
    }
  }

  async findAll(query: any, user: any) {
    const organizationId = user.organizationId;
    const { status, priority, projectId, departmentId, assigneeId, category, moduleId, search, overdue, individual, page = 1, limit = 50, approverId, createdById } = query;

    await this.escalateOverdue(user);
    await this.materializeRecurring(organizationId).catch(() => {});

    const where: any = { OR: [{ organizationId }, { project: { organizationId } }] };
    // Private 1-on-1 tasks are restricted to Admin/Super Admin, the assignee,
    // or the creator — even for managers/strategists (non-admin roles).
    if (!this.isAdmin(user)) {
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { isIndividual: false },
            {
              isIndividual: true,
              OR: [
                { assignees: { some: { userId: user.id } } },
                { createdById: user.id },
              ],
            },
          ],
        },
      ];
    }
    // Employees see tasks assigned to them plus standalone tasks they created themselves
    if (!this.isManager(user)) {
      where.AND = [
        ...(where.AND ?? []),
        { OR: [{ assignees: { some: { userId: user.id } } }, { createdById: user.id, isIndividual: true }] },
      ];
    }
    if (status) where.status = status;
    if (priority) where.priority = priority;
    if (projectId) where.projectId = projectId;
    if (individual === 'true') where.isIndividual = true;
    if (individual === 'false') where.isIndividual = false;
    if (departmentId) where.departmentId = departmentId;
    if (category) where.category = category;
    if (moduleId) where.moduleId = moduleId;
    if (assigneeId) where.assignees = { some: { userId: assigneeId } };
    if (approverId === 'me') where.approverId = user.id;
    else if (approverId) where.approverId = approverId;
    if (createdById === 'me') where.createdById = user.id;
    else if (createdById) where.createdById = createdById;
    if (overdue === 'true') {
      where.deadline = { lt: new Date() };
      where.status = { notIn: ['completed', 'cancelled', 'approved'] };
    }
    if (search) {
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { taskNumber: { contains: search, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const [tasks, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: { ...ASSIGNEE_INCLUDE, checklists: true, _count: { select: { comments: true, attachments: true } } },
        skip: (page - 1) * limit,
        take: parseInt(limit),
        orderBy: [{ deadline: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.task.count({ where }),
    ]);

    // Progress is always derived from workflow status, never stored manually
    const withProgress = tasks.map((t) => ({ ...t, progress: taskProgress(t.status) }));
    return { tasks: withProgress, pagination: { page: parseInt(page), limit: parseInt(limit), total, totalPages: Math.ceil(total / limit) } };
  }

  async findMyTasks(query: any, user: any) {
    // findAll runs the overdue carry-forward escalation before querying
    return this.findAll({ ...query, assigneeId: user.id }, { ...user, roles: [{ role: { name: 'Super Admin' } }] });
  }

  async categories(organizationId: string, user?: any) {
    const rows = await this.prisma.task.findMany({
      where: { category: { not: null }, project: { organizationId } },
      select: { category: true, isIndividual: true, createdById: true, assignees: { select: { userId: true } } },
    });
    // Never leak categories that only exist on private 1-on-1 tasks
    const visible = user && !this.isAdmin(user)
      ? rows.filter((t) => !t.isIndividual || t.createdById === user.id || t.assignees.some((a) => a.userId === user.id))
      : rows;
    return [...new Set(visible.map((r) => r.category).filter(Boolean))];
  }

  async findOne(id: string, organizationId: string, user?: any) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: {
        ...ASSIGNEE_INCLUDE,
        comments: {
          include: { user: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        attachments: true,
        checklists: { orderBy: { order: 'asc' } },
        statusHistory: {
          orderBy: { changedAt: 'desc' },
          take: 30,
        },
      },
    });
    if (!task) throw new NotFoundException('Task not found');
    if (task.project && task.project.organizationId !== organizationId) throw new ForbiddenException('Access denied');
    if (user) this.assertIndividualAccess(task, user);
    const approver = task.approverId
      ? await this.prisma.user.findUnique({
          where: { id: task.approverId },
          select: {
            id: true, firstName: true, lastName: true,
            employeeProfile: { select: { designation: true } },
            roles: { include: { role: { select: { name: true } } } },
          },
        })
      : null;
    return { ...task, approver, progress: taskProgress(task.status) };
  }

  /**
   * Minimal assignee directory for the Create Task "Assign To" picker.
   * Available to every authenticated role (unlike /users which is HR/Manager only)
   * and deliberately excludes Client accounts.
   */
  async assigneeOptions(organizationId: string) {
    const users = await this.prisma.user.findMany({
      where: { organizationId, isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        avatar: true,
        department: { select: { name: true } },
        employeeProfile: { select: { designation: true } },
        roles: { include: { role: { select: { name: true } } } },
      },
      orderBy: [{ firstName: 'asc' }],
    });
    return users
      .filter((u) => !(u.roles ?? []).some((r: any) => r.role?.name === 'Client'))
      .map((u) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        avatar: u.avatar,
        roleNames: (u.roles ?? []).map((r: any) => r.role?.name).filter(Boolean),
        department: u.department,
        employeeProfile: u.employeeProfile,
      }));
  }

  /**
   * Peer-to-peer assignment tracking.
   * - Admin/Super Admin: every task pair where a non-admin member assigned to
   *   another member (Team Assignments tab).
   * - Everyone else: strictly the pairs they are a party to — tasks they created
   *   (`createdByMe`) or tasks assigned to them (`assignedToMe`).
   */
  async peerAssignments(user: any) {
    const organizationId = user.organizationId;
    const admin = this.isAdmin(user);
    const tasks = await this.prisma.task.findMany({
      where: {
        organizationId,
        createdById: { not: null },
        assignees: { some: {} },
        ...(admin
          ? {}
          : { OR: [{ createdById: user.id }, { assignees: { some: { userId: user.id } } }] }),
      },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        deadline: true,
        progress: true,
        isIndividual: true,
        isSelfTask: true,
        createdAt: true,
        createdById: true,
        project: { select: { id: true, name: true } },
        assignees: { select: { userId: true, user: { select: PEER_USER_SELECT } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });

    const creatorIds = [...new Set(tasks.map((t) => t.createdById).filter(Boolean))] as string[];
    const creators = await this.prisma.user.findMany({
      where: { id: { in: creatorIds } },
      select: PEER_USER_SELECT,
    });
    const creatorMap = new Map(creators.map((c) => [c.id, c]));

    const items: any[] = [];
    for (const t of tasks) {
      const creator = creatorMap.get(t.createdById!);
      if (!creator) continue;
      const creatorPeer = peerUser(creator);
      if (!creatorPeer) continue;
      for (const a of t.assignees) {
        const assigneePeer = peerUser(a.user);
        if (!assigneePeer || a.userId === t.createdById) continue;
        // Admin view tracks assignments made BY non-admin members only.
        if (admin && isAdminRoleNames(creatorPeer.roleNames)) continue;
        items.push({
          id: `${t.id}:${a.userId}`,
          taskId: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          deadline: t.deadline,
          progress: t.progress,
          isIndividual: t.isIndividual,
          isSelfTask: t.isSelfTask,
          createdAt: t.createdAt,
          project: t.project,
          creator: creatorPeer,
          assignee: assigneePeer,
        });
      }
    }

    if (admin) return { scope: 'all', items };

    // Strict 2-party rule: a pair is visible only to its creator and assignee.
    const mine = items.filter((i) => i.creator.id === user.id || i.assignee.id === user.id);
    return {
      scope: 'mine',
      createdByMe: mine.filter((i) => i.creator.id === user.id),
      assignedToMe: mine.filter((i) => i.assignee.id === user.id),
    };
  }

  /** Minimal approver directory (Admin / Strategist / Manager) for the Send Approval To selector. */
  async approverOptions(organizationId: string) {
    const users = await this.prisma.user.findMany({
      where: { organizationId, isActive: true },
      select: {
        id: true, firstName: true, lastName: true, email: true,
        employeeProfile: { select: { designation: true } },
        roles: { include: { role: { select: { name: true } } } },
      },
      orderBy: [{ firstName: 'asc' }],
    });
    return users.filter((u) => {
      const names = (u.roles ?? []).map((r: any) => r.role?.name ?? '').join(' ');
      return /admin|strategist|manager/i.test(names);
    });
  }

  async update(id: string, dto: UpdateTaskDto & { assigneeIds?: string[] }, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    const manager = this.isManager(user);
    const assignee = this.isAssignee(task, user.id);
    const { assigneeIds, ...fields } = dto;
    // Employees may self-assign a task to themselves even before being an assignee
    const selfAssignOnly = !manager && Array.isArray(assigneeIds) && assigneeIds.length === 1 && assigneeIds[0] === user.id;
    if (!manager && !assignee && !selfAssignOnly) throw new ForbiddenException('You can only edit tasks assigned to you');
    if (!manager) {
      // Employees may only edit description and remote-work fields on their own tasks
      const allowed = ['description', 'workNote', 'deliverableUrl', 'approverId', 'approvalChain'];
      for (const key of Object.keys(fields)) {
        if (!allowed.includes(key)) delete (fields as any)[key];
      }
    }

    const updated = await this.prisma.task.update({
      where: { id },
      data: fields,
      include: ASSIGNEE_INCLUDE,
    });

    if (assigneeIds && selfAssignOnly) {
      const has = task.assignees.some((a) => a.userId === user.id);
      if (!has) {
        await this.prisma.taskAssignee.create({ data: { taskId: id, userId: user.id } });
      }
      if (!task.isSelfTask) {
        await this.prisma.task.update({ where: { id }, data: { isSelfTask: true } });
      }
    } else if (assigneeIds && manager) {
      const currentIds = task.assignees.map((a) => a.userId);
      const toAdd = assigneeIds.filter((u) => !currentIds.includes(u));
      const toRemove = currentIds.filter((u) => !assigneeIds.includes(u));
      if (toAdd.length) {
        await this.prisma.taskAssignee.createMany({ data: toAdd.map((userId) => ({ taskId: id, userId })), skipDuplicates: true });
        await this.notifications.notifyMany(toAdd, 'task_assigned', 'New Task Assigned', `"${task.title}" (${task.taskNumber})`, `/tasks/${id}`, { taskId: id, ...(task.projectId ? { projectId: task.projectId } : {}) });
      }
      if (toRemove.length) {
        await this.prisma.taskAssignee.deleteMany({ where: { taskId: id, userId: { in: toRemove } } });
        await this.notifications.notifyMany(toRemove, 'task_unassigned', 'Task unassigned', `You were removed from "${task.title}"`, '/tasks');
      }
    }

    await this.prisma.auditLog.create({
      data: { organizationId: user.organizationId, userId: user.id, action: 'update', resource: 'task', resourceId: id },
    });
    return this.findOne(id, user.organizationId);
  }

  async remove(id: string, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    if (!this.isManager(user)) throw new ForbiddenException('Only managers can delete tasks');
    await this.prisma.task.delete({ where: { id } });
    await this.prisma.auditLog.create({
      data: { organizationId: user.organizationId, userId: user.id, action: 'delete', resource: 'task', resourceId: id, changes: { title: task.title } },
    });
    return { message: 'Task deleted successfully' };
  }

  /** Employee starts work: todo/changes_requested → in_progress */
  async start(id: string, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    if (!this.isAssignee(task, user.id) && !this.isManager(user)) throw new ForbiddenException('Not your task');
    if (!['todo', 'changes_requested', 'on_hold'].includes(task.status)) {
      throw new BadRequestException(`Cannot start a task in status "${task.status}"`);
    }
    return this.changeStatus(id, task.status, 'in_progress', user.id, { startDate: task.startDate ?? new Date() });
  }

  /**
   * Employee submits work. Two-tier routing:
   *  - routeTo 'strategist' → in_review with approverId = org Strategist
   *  - routeTo 'admin'      → in_review, any manager/admin may approve
   *  - default              → requiresApproval ? in_review : completed
   */
  async submit(id: string, note: string | undefined, user: any, routeTo?: 'strategist' | 'admin') {
    const task = await this.getTask(id, user.organizationId, user);
    if (!this.isAssignee(task, user.id) && !this.isManager(user)) throw new ForbiddenException('Not your task');
    if (!['todo', 'in_progress', 'changes_requested', 'on_hold'].includes(task.status)) {
      throw new BadRequestException(`Cannot submit a task in status "${task.status}"`);
    }
    if (note) {
      await this.prisma.taskComment.create({ data: { taskId: id, userId: user.id, content: `📤 Submitted for review: ${note}` } });
    }

    // Resolve the designated approver for the two-tier flow.
    let approverId: string | null = null;
    let routedTo: 'strategist' | 'admin' | null = null;
    if (routeTo === 'strategist') {
      const link = await this.prisma.userRole.findFirst({
        where: {
          user: { organizationId: user.organizationId, isActive: true },
          role: { name: { contains: 'Strategist', mode: 'insensitive' } },
        },
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'asc' },
      });
      if (link?.user) {
        approverId = link.user.id;
        routedTo = 'strategist';
      } else {
        routedTo = 'admin'; // no strategist in org — fall back to admin queue
      }
    } else if (routeTo === 'admin') {
      routedTo = 'admin';
    }

    const needsReview = !!routeTo || task.requiresApproval;
    if (needsReview) {
      const updated = await this.changeStatus(id, task.status, 'in_review', user.id, {
        requiresApproval: true,
        ...(approverId ? { approverId } : {}),
      });
      // Notify reviewers: designated approver, task creator, project owner, admins/PMs
      const reviewers = await this.notifications.userIdsWithRoles(user.organizationId, MANAGER_ROLES);
      if (task.createdById) reviewers.push(task.createdById);
      if (approverId) reviewers.push(approverId);
      const who = routedTo === 'strategist' ? 'the Strategist' : 'an Admin';
      await this.notifications.notifyMany(
        reviewers.filter((r) => r !== user.id),
        'approval_request',
        'Work submitted for approval',
        `${user.firstName} submitted "${task.title}" (${task.taskNumber}) for ${who} approval`,
        `/tasks/${id}`,
      );
      return { task: updated, completed: false, playCompletionSound: false, routedTo };
    }

    const updated = await this.changeStatus(id, task.status, 'completed', user.id, { completedAt: new Date() });
    if (task.createdById && task.createdById !== user.id) {
      await this.notifications.notify(task.createdById, 'task_completed', 'Task completed', `"${task.title}" (${task.taskNumber}) was completed`, `/tasks/${id}`);
    }
    return { task: updated, completed: true, playCompletionSound: true };
  }

  /** Reviewer decision on submitted work. */
  async review(id: string, action: 'approve' | 'changes', feedback: string | undefined, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    // Managers review anything; a Strategist may only review tasks routed to them (approverId).
    const strategistApprover = this.isStrategist(user) && task.approverId === user.id;
    if (!this.isManager(user) && !strategistApprover) throw new ForbiddenException('Only managers can review tasks');
    if (task.status !== 'in_review') throw new BadRequestException('Task is not awaiting review');

    if (action === 'changes') {
      if (!feedback?.trim()) throw new BadRequestException('Feedback is required when requesting changes');
      const updated = await this.changeStatus(id, task.status, 'changes_requested', user.id);
      await this.prisma.taskComment.create({ data: { taskId: id, userId: user.id, content: `🔁 Changes requested: ${feedback}` } });
      await this.notifications.notifyMany(
        task.assignees.map((a) => a.userId),
        'changes_requested',
        'Changes requested',
        `"${task.title}": ${feedback}`,
        `/tasks/${id}`,
      );
      return { task: updated, completed: false };
    }

    const updated = await this.changeStatus(id, task.status, 'completed', user.id, { completedAt: new Date() });
    await this.prisma.taskComment.create({ data: { taskId: id, userId: user.id, content: `✅ Approved${feedback ? `: ${feedback}` : ''}` } });
    await this.notifications.notifyMany(
      task.assignees.map((a) => a.userId).filter((u) => u !== user.id),
      'task_approved',
      'Task approved',
      `"${task.title}" (${task.taskNumber}) was approved`,
      `/tasks/${id}`,
    );
    return { task: updated, completed: true };
  }

  /** Generic status change (managers; employees on own tasks for hold/reopen). */
  async updateStatus(id: string, status: string, user: any) {
    if (!VALID_STATUSES.includes(status)) throw new BadRequestException(`Invalid status "${status}"`);
    const task = await this.getTask(id, user.organizationId, user);
    const manager = this.isManager(user);
    const assignee = this.isAssignee(task, user.id);
    // The member who delegated a task may pull it back (Retrieve) while it is
    // still open — used by the peer-assignment dashboards.
    const creatorRetrieve = task.createdById === user.id && ['todo', 'in_progress', 'on_hold'].includes(status);
    if (!manager && !assignee && !creatorRetrieve) throw new ForbiddenException('Not your task');

    // Approval-gated tasks can only reach completed via the review flow
    if (task.requiresApproval && status === 'completed' && !manager) {
      throw new ForbiddenException('This task requires manager approval before completion');
    }
    if (!manager && !['on_hold', 'in_progress', 'todo'].includes(status)) {
      throw new ForbiddenException('Use the submit action to progress this task');
    }

    const completed = status === 'completed';
    return this.changeStatus(id, task.status, status, user.id, {
      completedAt: completed ? new Date() : null,
    });
  }

  /**
   * 4-stage creative approval pipeline:
   *   1 Created Design → 2 Strategist Review → 3 Client Review → 4 Posted (completed)
   * `action: 'revision'` sends the task back for rework from any stage.
   */
  async setCreativeStage(id: string, body: { stage?: number; action?: string; note?: string }, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    const manager = this.isManager(user);
    const assignee = this.isAssignee(task, user.id);
    if (!manager && !assignee) throw new ForbiddenException('Not your task');

    const STAGE_NAMES = ['Not started', 'Created Design', 'Sent for Strategist Review', 'Sent for Client Review', 'Posted'];
    const STAGE_STATUS: Record<number, string> = { 1: 'in_progress', 2: 'in_review', 3: 'client_review', 4: 'completed' };

    // Request Revision — reviewer sends work back
    if (body.action === 'revision') {
      if (!manager && !assignee) throw new ForbiddenException('Only reviewers can request revision');
      const note = body.note?.trim();
      if (!note) throw new BadRequestException('A revision note is required');
      const updated = await this.changeStatus(id, task.status, 'changes_requested', user.id);
      await this.prisma.task.update({ where: { id }, data: { creativeStage: Math.max(0, (task.creativeStage ?? 0) - 1) } });
      await this.prisma.taskComment.create({
        data: { taskId: id, userId: user.id, content: `🔁 Revision requested at "${STAGE_NAMES[task.creativeStage ?? 0]}": ${note}` },
      });
      await this.notifications.notifyMany(
        task.assignees.map((a) => a.userId).filter((u) => u !== user.id),
        'changes_requested',
        'Revision requested',
        `"${task.title}": ${note}`,
        `/tasks/${id}`,
      );
      return this.findOne(id, user.organizationId);
    }

    const stage = Math.min(4, Math.max(0, Math.floor(body.stage ?? 0)));
    if (stage === (task.creativeStage ?? 0)) return this.findOne(id, user.organizationId);

    // Stage 3 (client review) & stage transitions to review stages are reviewer actions —
    // employees may only advance 0→1 (mark created) and assignees may move forward freely.
    const targetStatus = STAGE_STATUS[stage];
    const note = body.note?.trim();
    if (note) {
      await this.prisma.taskComment.create({ data: { taskId: id, userId: user.id, content: `🎨 ${STAGE_NAMES[stage]}${note ? `: ${note}` : ''}` } });
    }

    const extra: any = { creativeStage: stage, creativeStageAt: new Date() };
    if (stage === 4) extra.completedAt = new Date();

    const updated = targetStatus && task.status !== targetStatus
      ? await this.changeStatus(id, task.status, targetStatus, user.id, extra)
      : await this.prisma.task.update({ where: { id }, data: extra, include: ASSIGNEE_INCLUDE });

    // Notify assignees + managers on every stage move
    const reviewers = await this.notifications.userIdsWithRoles(user.organizationId, MANAGER_ROLES);
    const recipients = [...new Set([...task.assignees.map((a) => a.userId), ...reviewers, task.createdById].filter((u): u is string => !!u && u !== user.id))];
    await this.notifications.notifyMany(
      recipients,
      'creative_stage',
      `Creative: ${STAGE_NAMES[stage]}`,
      `"${task.title}" moved to ${STAGE_NAMES[stage]}${task.project?.name ? ` • ${task.project.name}` : ''}`,
      `/tasks/${id}`,
      { taskId: id, creativeStage: stage, ...(task.projectId ? { projectId: task.projectId } : {}) },
    );

    return this.findOne(id, user.organizationId);
  }

  /**
   * Configurable task-type workflow engine.
   * `creativeStage` stores the index of the current pipeline step.
   * action: 'approve' advances one step (final step → completed 100%),
   *         'skip' bypasses an optional client step,
   *         'revision' sends the task back to In Progress with a note.
   */
  async workflowStep(id: string, body: { action?: string; note?: string }, user: any) {
    const task = await this.getTask(id, user.organizationId, user);
    const reviewer = this.isManager(user) || this.isStrategist(user) || (!!task.approverId && task.approverId === user.id);
    const assignee = this.isAssignee(task, user.id);
    if (!reviewer && !assignee) throw new ForbiddenException('Not your task');
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new BadRequestException('Task is already closed');
    }

    const { steps } = taskWorkflow(task);
    const current = Math.min(Math.max(task.creativeStage ?? 0, 0), steps.length - 1);
    const step = steps[current];
    const done = () => this.findOne(id, user.organizationId);

    // Revision & skip are reviewer-only actions
    if (!reviewer && (body.action === 'revision' || body.action === 'skip')) {
      throw new ForbiddenException('Only reviewers can request revisions or skip stages');
    }

    if (body.action === 'revision') {
      const note = body.note?.trim();
      if (!note) throw new BadRequestException('A revision note is required');
      await this.changeStatus(id, task.status, 'changes_requested', user.id, { creativeStage: 0, creativeStageAt: new Date() });
      await this.prisma.taskComment.create({
        data: { taskId: id, userId: user.id, content: `🔁 Revision requested at "${step.label}": ${note}` },
      });
      await this.notifications.notifyMany(
        task.assignees.map((a) => a.userId).filter((u) => u !== user.id),
        'changes_requested',
        'Revision requested',
        `"${task.title}": ${note}`,
        `/tasks/${id}`,
      );
      return done();
    }

    const advanceTo = (next: number) => {
      const target = steps[next];
      const extra: any = { creativeStage: next, creativeStageAt: new Date() };
      if (target.final) {
        extra.completedAt = new Date();
        extra.progress = 100;
      }
      return target.status !== task.status || next !== current
        ? this.changeStatus(id, task.status, target.status, user.id, extra)
        : this.prisma.task.update({ where: { id }, data: extra, include: ASSIGNEE_INCLUDE });
    };

    if (body.action === 'skip') {
      const next = steps[current + 1];
      if (!next?.client) throw new BadRequestException('The next stage is not an optional client step');
      if (task.clientApprovalRequired) throw new BadRequestException('Client approval is required for this task');
      // Skip the client step entirely — land on the step after it
      const after = current + 2;
      if (after >= steps.length) throw new BadRequestException('Nothing left to skip to');
      const target = steps[after];
      const extra: any = { creativeStage: after, creativeStageAt: new Date() };
      if (target.final) { extra.completedAt = new Date(); extra.progress = 100; }
      await (target.status !== task.status
        ? this.changeStatus(id, task.status, target.status, user.id, extra)
        : this.prisma.task.update({ where: { id }, data: extra, include: ASSIGNEE_INCLUDE }));
      return done();
    }

    // Explicit employee submission — never completes the task, routes to the approver
    if (body.action === 'submit') {
      if (!assignee && !reviewer) throw new ForbiddenException('Only the assignee can submit this task');
      if (!reviewer && step.key !== 'work') throw new ForbiddenException('Task already submitted for review');
      let next = current + 1;
      if (next < steps.length && !steps[next].final) {
        await advanceTo(next);
      } else {
        // Pipeline has no review step (e.g. General) — park it In Review for the approver
        await this.changeStatus(id, task.status, 'in_review', user.id);
      }
      const reviewerIds = await this.notifications.userIdsWithRoles(user.organizationId, MANAGER_ROLES);
      const recipients = [...new Set([task.approverId, ...reviewerIds].filter((u): u is string => !!u && u !== user.id))];
      await this.notifications.notifyMany(
        recipients,
        'task_submitted',
        'Task submitted for approval',
        `"${task.title}" is ready for review${task.approverId ? '' : ' (no specific approver — routed to managers)'}`,
        `/task-approvals`,
        { taskId: id, ...(task.projectId ? { projectId: task.projectId } : {}) },
      );
      return done();
    }

    // Reviewer fast-path: approve & complete jumps straight to the final step (100%)
    if (body.action === 'complete') {
      if (!reviewer) throw new ForbiddenException('Only the approver can complete this task');
      const last = steps.length - 1;
      const target = steps[last];
      const extra: any = { creativeStage: last, creativeStageAt: new Date(), completedAt: new Date(), progress: 100 };
      await (target.status !== task.status
        ? this.changeStatus(id, task.status, target.status, user.id, extra)
        : this.prisma.task.update({ where: { id }, data: extra, include: ASSIGNEE_INCLUDE }));
      const reviewers = await this.notifications.userIdsWithRoles(user.organizationId, MANAGER_ROLES);
      const recipients = [...new Set([...task.assignees.map((a) => a.userId), ...reviewers, task.createdById].filter((u): u is string => !!u && u !== user.id))];
      await this.notifications.notifyMany(recipients, 'task_completed', 'Task approved & completed', `"${task.title}" (${task.taskNumber}) was approved and completed`, `/tasks/${id}`, { taskId: id });
      return done();
    }

    // approve (default)
    // Assignees may only submit work forward from the first "In Progress" step —
    // they can never approve review stages or complete the task themselves.
    if (!reviewer && (step.key !== 'work' || steps[current + 1]?.final)) {
      throw new ForbiddenException('Employees must use Submit for Approval — only the approver can complete this task');
    }
    let next = current + 1;
    if (next >= steps.length) next = steps.length - 1; // already on final step → approve completes
    // A reviewer approving out of the transient "Submitted" marker jumps past the
    // review stage in one click (the review IS the approval action).
    if (reviewer && step.key === 'submitted' && steps[next + 1] && steps[next + 1].status === 'in_review' && !steps[next + 1].client) {
      next += 1;
    }
    await advanceTo(next);

    // Notify assignees + managers about the stage move
    const reviewers = await this.notifications.userIdsWithRoles(user.organizationId, MANAGER_ROLES);
    const recipients = [...new Set([...task.assignees.map((a) => a.userId), ...reviewers, task.createdById].filter((u): u is string => !!u && u !== user.id))];
    await this.notifications.notifyMany(
      recipients,
      'creative_stage',
      `Workflow: ${steps[next].label}`,
      `"${task.title}" moved to ${steps[next].label}${task.project?.name ? ` • ${task.project.name}` : ''}`,
      `/tasks/${id}`,
      { taskId: id, creativeStage: next, ...(task.projectId ? { projectId: task.projectId } : {}) },
    );
    return done();
  }

  async addComment(taskId: string, body: { content: string; userId: string }, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    return this.prisma.taskComment.create({
      data: { taskId, userId: body.userId, content: body.content },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  async addChecklistItem(taskId: string, title: string, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    const count = await this.prisma.taskChecklist.count({ where: { taskId } });
    return this.prisma.taskChecklist.create({ data: { taskId, title, order: count } });
  }

  async toggleChecklistItem(taskId: string, itemId: string, completed: boolean, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    return this.prisma.taskChecklist.update({ where: { id: itemId }, data: { completed } });
  }

  async removeChecklistItem(taskId: string, itemId: string, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    await this.prisma.taskChecklist.delete({ where: { id: itemId } });
    return { message: 'Checklist item removed' };
  }

  async addAttachment(taskId: string, file: { name: string; url: string; size?: number; mimeType?: string }, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    return this.prisma.taskAttachment.create({
      data: { taskId, name: file.name, url: file.url, size: file.size, mimeType: file.mimeType, uploadedBy: user.id },
    });
  }

  // ---- Task dependencies ----

  private static readonly DEP_TASK_INCLUDE = {
    assignees: { include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } } },
    project: { select: { id: true, name: true } },
  };

  /** All dependency links with both endpoint tasks — powers the Dependency Map. */
  async dependencyMap(user: any) {
    const deps = await this.prisma.taskDependency.findMany({
      include: {
        task: { include: TasksService.DEP_TASK_INCLUDE },
        dependsOnTask: { include: TasksService.DEP_TASK_INCLUDE },
      },
      orderBy: { createdAt: 'asc' },
    });
    return { dependencies: deps };
  }

  /** Dependencies touching a single task: rows where it is the dependent or the predecessor. */
  async taskDependencies(taskId: string, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    const deps = await this.prisma.taskDependency.findMany({
      where: { OR: [{ taskId }, { dependsOnTaskId: taskId }] },
      include: {
        task: { include: TasksService.DEP_TASK_INCLUDE },
        dependsOnTask: { include: TasksService.DEP_TASK_INCLUDE },
      },
    });
    return { dependencies: deps };
  }

  async addDependency(taskId: string, dependsOnTaskId: string, type: string | undefined, user: any) {
    if (!dependsOnTaskId || dependsOnTaskId === taskId) {
      throw new BadRequestException('A task cannot depend on itself');
    }
    await this.getTask(taskId, user.organizationId, user);
    const predecessor = await this.prisma.task.findUnique({ where: { id: dependsOnTaskId } });
    if (!predecessor) throw new NotFoundException('Predecessor task not found');

    // Cycle check: does the predecessor already (transitively) depend on this task?
    const seen = new Set<string>([dependsOnTaskId]);
    let frontier = [dependsOnTaskId];
    while (frontier.length) {
      const rows = await this.prisma.taskDependency.findMany({
        where: { taskId: { in: frontier } },
        select: { dependsOnTaskId: true },
      });
      frontier = [];
      for (const r of rows) {
        if (r.dependsOnTaskId === taskId) throw new BadRequestException('This dependency would create a circular reference');
        if (!seen.has(r.dependsOnTaskId)) { seen.add(r.dependsOnTaskId); frontier.push(r.dependsOnTaskId); }
      }
    }

    return this.prisma.taskDependency.upsert({
      where: { taskId_dependsOnTaskId: { taskId, dependsOnTaskId } },
      update: { type: type ?? 'finish_to_start' },
      create: { taskId, dependsOnTaskId, type: type ?? 'finish_to_start' },
      include: {
        task: { include: TasksService.DEP_TASK_INCLUDE },
        dependsOnTask: { include: TasksService.DEP_TASK_INCLUDE },
      },
    });
  }

  async removeDependency(taskId: string, dependsOnTaskId: string, user: any) {
    await this.getTask(taskId, user.organizationId, user);
    await this.prisma.taskDependency.deleteMany({ where: { taskId, dependsOnTaskId } });
    return { message: 'Dependency removed' };
  }
}
