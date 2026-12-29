import { IsString, IsOptional, IsEnum, IsDateString, IsInt, IsUUID, IsBoolean, IsArray } from 'class-validator';

export class CreateTaskDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(['todo', 'in_progress', 'on_hold', 'in_review', 'changes_requested', 'approved', 'completed', 'cancelled'])
  status?: string;

  @IsOptional()
  @IsEnum(['low', 'medium', 'high', 'urgent'])
  priority?: string;

  @IsOptional()
  @IsString()
  category?: string;

  /** Configurable workflow engine: one of the 8 task-type pipeline keys. */
  @IsOptional()
  @IsString()
  taskType?: string;

  /** When true, client-deliverable pipelines include the optional Client Approval step. */
  @IsOptional()
  @IsBoolean()
  clientApprovalRequired?: boolean;

  /** When true, a Strategist Review step is inserted before the final Admin Review. */
  @IsOptional()
  @IsBoolean()
  approvalChain?: boolean;

  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  clientVisible?: boolean;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  deadline?: string;

  @IsOptional()
  @IsInt()
  estimatedHours?: number;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsUUID()
  moduleId?: string;

  @IsOptional()
  @IsArray()
  assigneeIds?: string[];

  @IsOptional()
  @IsBoolean()
  isIndividual?: boolean;

  /** Self-task created by and assigned to the current user. */
  @IsOptional()
  @IsBoolean()
  isSelfTask?: boolean;

  /** Specific user asked to approve this task/request (additive, optional). */
  @IsOptional()
  @IsUUID()
  approverId?: string;

  /** Day offset within a project cycle / standalone schedule (Day 1 = startDate). */
  @IsOptional()
  @IsInt()
  dayOffset?: number;

  /** Remote-work note / deliverable link logged by the assignee. */
  @IsOptional()
  @IsString()
  workNote?: string;

  @IsOptional()
  @IsString()
  deliverableUrl?: string;

  /** Recurring task: repeats on the given rule until recurrenceEndDate (optional). */
  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @IsOptional()
  @IsEnum(['DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY'])
  recurrenceRule?: string;

  @IsOptional()
  @IsDateString()
  recurrenceEndDate?: string;
}
