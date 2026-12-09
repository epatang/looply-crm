// Shared configurable task-type workflow pipelines.
// Mirrors TASK_WORKFLOWS in apps/api/src/tasks/tasks.service.ts — keep in sync.
export interface WorkflowStepDef {
  key: string;
  label: string;
  status: string;
  client?: boolean;
  final?: boolean;
}

export const TASK_WORKFLOWS: Record<string, { label: string; steps: WorkflowStepDef[] }> = {
  general: { label: 'General Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  manager_reviewed: { label: 'Manager-Reviewed', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  creative: { label: 'Creative Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  social: { label: 'Social Media Posting', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'client', label: 'Client (optional)', status: 'client_review', client: true },
    { key: 'published', label: 'Published', status: 'completed', final: true },
  ]},
  research: { label: 'Research Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  sales: { label: 'Sales Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  operations: { label: 'Operations Task', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'done', label: 'Completed', status: 'completed', final: true },
  ]},
  client_deliverable: { label: 'Client Deliverable', steps: [
    { key: 'work', label: 'In Progress', status: 'in_progress' },
    { key: 'submitted', label: 'Submitted', status: 'in_review' },
    { key: 'admin_review', label: 'Admin Review', status: 'in_review' },
    { key: 'client', label: 'Client Approval', status: 'client_review', client: true },
    { key: 'delivered', label: 'Delivered', status: 'completed', final: true },
  ]},
};

export const TASK_TYPE_KEYS = ['general', 'manager_reviewed', 'creative', 'social', 'research', 'sales', 'operations', 'client_deliverable'] as const;
export type TaskTypeKey = (typeof TASK_TYPE_KEYS)[number];

export const TASK_TYPE_TONES: Record<string, string> = {
  general: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700',
  manager_reviewed: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30',
  creative: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-500/10 dark:text-fuchsia-400 dark:ring-fuchsia-500/30',
  social: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30',
  research: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30',
  sales: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  operations: 'bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-400 dark:ring-cyan-500/30',
  client_deliverable: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/30',
};

export const CLIENT_STEP_TYPES = new Set<TaskTypeKey>(['creative', 'social', 'client_deliverable']);
export const DONE_STATUSES = ['completed', 'approved'];

export function taskTypeOf(task: { taskType?: string | null }): TaskTypeKey {
  return (task.taskType && task.taskType in TASK_WORKFLOWS ? task.taskType : 'general') as TaskTypeKey;
}

export function pipelineOf(task: { taskType?: string | null; requiresApproval?: boolean | null; approvalChain?: boolean | null }): { key: TaskTypeKey; label: string; steps: WorkflowStepDef[] } {
  const key = taskTypeOf(task);
  const def = TASK_WORKFLOWS[key];
  let steps = def.steps;
  if (key === 'sales' && !task.requiresApproval) steps = steps.filter((s) => s.key === 'work' || s.final);
  if (task.approvalChain && key !== 'general' && steps.some((s) => s.key === 'admin_review')) {
    const idx = steps.findIndex((s) => s.key === 'admin_review');
    steps = [...steps.slice(0, idx), { key: 'strat_review', label: 'Strategist Review', status: 'in_review' }, ...steps.slice(idx)];
  }
  return { key, label: def.label, steps };
}

export function stageIndex(task: { creativeStage?: number | null }, stepsLen: number): number {
  return Math.min(Math.max(task.creativeStage ?? 0, 0), stepsLen - 1);
}
