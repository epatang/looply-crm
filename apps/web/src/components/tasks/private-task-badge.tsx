'use client';

import { Lock } from 'lucide-react';
import { fullName } from '@/lib/format';

/** Violet lock pill shown on private 1-on-1 (isIndividual) tasks in list & kanban views. */
export function PrivateTaskBadge({ task, className = '' }: { task: any; className?: string }) {
  const a = task?.assignees?.[0]?.user ?? task?.assignees?.[0];
  const name = a ? fullName(a) : '';
  const label = name && name !== '—' ? name : 'Assignee';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-violet-200/70 bg-violet-50 px-1.5 py-px text-[9px] font-bold text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300 ${className}`}
      title="Private 1-on-1 task — visible only to Admin and the assigned person"
    >
      <Lock className="h-2 w-2" /> Private · Only Admin &amp; {label}
    </span>
  );
}
