'use client';

import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SubtaskDraft {
  id: string;
  title: string;
}

export function newSubtaskDraft(): SubtaskDraft {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: '' };
}

/** Non-blank subtask titles in entry order — safe to POST as checklist items. */
export function subtaskTitles(items: SubtaskDraft[]): string[] {
  return items.map((i) => i.title.trim()).filter(Boolean);
}

/**
 * Optional inline subtask builder for create-task modals.
 * Backed by the existing TaskChecklist API (POST /tasks/:id/checklist).
 */
export function TaskSubtasksBuilder({
  items,
  onChange,
}: {
  items: SubtaskDraft[];
  onChange: (items: SubtaskDraft[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const addRow = (focusIndex?: number) => {
    const next = [...items, newSubtaskDraft()];
    onChange(next);
    setOpen(true);
    const idx = focusIndex ?? next.length - 1;
    setTimeout(() => inputRefs.current[idx]?.focus(), 0);
  };

  const setTitle = (id: string, title: string) =>
    onChange(items.map((i) => (i.id === id ? { ...i, title } : i)));

  const remove = (id: string) => onChange(items.filter((i) => i.id !== id));

  const filled = items.filter((i) => i.title.trim()).length;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => addRow()}
        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-600 transition hover:bg-emerald-500/10 dark:text-emerald-400"
      >
        <Plus className="h-3.5 w-3.5" /> Add Subtasks (Optional)
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
      <div className="space-y-2">
        {items.map((item, idx) => (
          <div key={item.id} className="flex items-center gap-2">
            <input
              ref={(el) => { inputRefs.current[idx] = el; }}
              type="text"
              value={item.title}
              onChange={(e) => setTitle(item.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addRow(idx + 1);
                }
              }}
              placeholder="Subtask title..."
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => remove(item.id)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-500/10"
              title="Remove subtask"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => addRow()}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 transition hover:text-emerald-700 dark:text-emerald-400"
        >
          <Plus className="h-3 w-3" /> Add another subtask
        </button>
        {items.length > 0 && (
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums', filled ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400')}>
            {items.length} subtask{items.length === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  );
}
