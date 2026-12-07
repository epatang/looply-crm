import { SMM_CYCLE_1 } from '@/lib/smm-template';

/* ------------------------------------------------------------------ */
/* Shared project-workflow template model                               */
/* Used by: Templates page  ⇄  Create New Project wizard (Step 1/3)    */
/* Persisted inside IssueTemplate.instructions as JSON.                */
/* ------------------------------------------------------------------ */

export interface WorkflowMilestone {
  day: number;
  title: string;
  owner: string; // 'editable' = Day-1 inline-editable assignee
}

export interface Deliverable {
  id: number;
  title: string;
  day: number; // publish day 5–24
  type: 'creative' | 'reel';
}

export interface ProjectTemplateData {
  service: string; // smm | website | seo | performance_ads | branding | other
  tenure?: string;
  day1Owner?: string; // inline-editable Day-1 assignee (e.g. 'Prachi')
  milestones: WorkflowMilestone[];
  deliverables: Deliverable[];
}

export const WORKFLOW_MILESTONES: WorkflowMilestone[] = [
  { day: 1, title: 'Onboarding on Cliq', owner: 'editable' },
  { day: 2, title: 'Setup & Intro Call', owner: 'Team · Strategist + Ads' },
  { day: 3, title: 'Strategy + Ads Meeting (Project Strategy & Ads)', owner: 'Strategist · Ads' },
  { day: 4, title: 'Content Calendar (24 Creatives + Videos)', owner: 'Strategist' },
  { day: 5, title: 'Design Start & Two-Stage Approval', owner: 'Designer → Internal Team → Client' },
  { day: 8, title: 'Ads Start', owner: 'Ads Manager' },
  { day: 15, title: 'Feedback Call & Weekly Meeting', owner: 'Team · Strategist' },
];

export function buildDefaultDeliverables(): Deliverable[] {
  return Array.from({ length: 24 }, (_, i) => ({
    id: i + 1,
    title: SMM_CYCLE_1[i % SMM_CYCLE_1.length]?.title ?? `Deliverable ${i + 1}`,
    day: 5 + (i % 20),
    type: i % 3 === 0 ? 'reel' : 'creative', // 8 reels / 16 creatives
  }));
}

/**
 * Silent two-stage design approval routing (background workflow — no UI graph):
 * Stage 1 Internal Team → Stage 2 Client. Internal reject → Designer;
 * Client reject → Strategist + Designer.
 */
export function approvalRoute(deliverableType: 'creative' | 'reel') {
  return {
    chain: ['Internal Team', 'Client'] as const,
    onInternalReject: 'Designer',
    onClientReject: ['Strategist', 'Designer'] as const,
    appliesTo: deliverableType,
  };
}

export const DEFAULT_SMM_TEMPLATE: { name: string; description: string; category: string; data: ProjectTemplateData } = {
  name: 'SMM & Ads 15-Day Workflow',
  description: 'Default SMM & Ads workflow: 7 day-offset milestones + 24 creative/reel deliverables (Day 5–24) with two-stage design approval.',
  category: 'smm',
  data: {
    service: 'smm',
    tenure: '1 Month',
    day1Owner: 'Prachi',
    milestones: WORKFLOW_MILESTONES,
    deliverables: buildDefaultDeliverables(),
  },
};

/* ---- Encode / decode via IssueTemplate.instructions ---- */

const MAGIC = 'LOOPLY_PROJECT_TEMPLATE_V1';

export function encodeTemplateInstructions(data: ProjectTemplateData): string {
  return `${MAGIC}\n${JSON.stringify(data)}`;
}

export function decodeTemplateInstructions(instructions?: string | null): ProjectTemplateData | null {
  if (!instructions) return null;
  const idx = instructions.indexOf('\n');
  const head = idx === -1 ? instructions : instructions.slice(0, idx);
  if (head.trim() !== MAGIC) return null;
  try {
    const parsed = JSON.parse(idx === -1 ? '{}' : instructions.slice(idx + 1));
    if (!parsed || !Array.isArray(parsed.milestones) || !Array.isArray(parsed.deliverables)) return null;
    return parsed as ProjectTemplateData;
  } catch {
    return null;
  }
}

export function deliverableCounts(deliverables: Deliverable[]) {
  const creatives = deliverables.filter((d) => d.type === 'creative').length;
  return { creatives, reels: deliverables.length - creatives, total: deliverables.length };
}
