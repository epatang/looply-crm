'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronDown, Search, User as UserIcon, X } from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { avatarSrc, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  dept: string;
  avatar: string | null;
}

function roleNamesOf(u: any): string[] {
  const src = u.roleNames ?? u.roles ?? [];
  if (!Array.isArray(src)) return [];
  return src
    .map((r: any) => (typeof r === 'string' ? r : r?.role?.name ?? r?.name))
    .filter((r): r is string => typeof r === 'string' && !!r);
}

function toMember(u: any): Member {
  return {
    id: u.id,
    name: fullName(u) || u.email || 'Member',
    email: u.email ?? '',
    role: roleNamesOf(u)[0] ?? u.employeeProfile?.designation ?? u.primaryRole ?? 'Member',
    dept: u.department?.name ?? u.departmentName ?? '',
    avatar: avatarSrc(u.avatar ?? u.avatarUrl ?? u.profilePicture ?? u.image),
  };
}

function MemberAvatar({ m, size = 'h-7 w-7' }: { m: Member; size?: string }) {
  return <UserAvatar name={m.name} src={m.avatar} className={size} textClassName="text-[10px]" />;
}

export interface AssigneePopoverSelectProps {
  label?: string;
  placeholder?: string;
  members: any[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  /** Multi-select chips (default) or single-select. */
  multiple?: boolean;
  disabled?: boolean;
  /** Optional "Auto-Assign by Role" toggle shown in the header bar. */
  autoAssign?: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    /** Small hint rendered under the trigger (e.g. the smart suggestion). */
    hint?: React.ReactNode;
  };
  /** When set, shows a leading "clear" row inside the popover (single-select "none" option). */
  clearLabel?: string;
  /** Current user's id — pinned to the top of the list and labelled "Me — email". */
  meId?: string;
  /** Extra classes merged onto the trigger box (e.g. height alignment). */
  triggerClassName?: string;
  /** Narrow-column mode: single inline avatar + name + × pill, no role badge, no wrapping. */
  compact?: boolean;
  /** Hide the label / auto-assign header bar (e.g. inside compact approval-stage cards). */
  hideHeader?: boolean;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export function AssigneePopoverSelect({
  label = 'Assign to',
  placeholder = 'Select team member...',
  members,
  selectedIds,
  onChange,
  multiple = true,
  disabled = false,
  autoAssign,
  clearLabel,
  meId,
  triggerClassName,
  compact = false,
  hideHeader = false,
}: AssigneePopoverSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const mapped = members.map(toMember);
    if (!meId) return mapped;
    return [...mapped].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));
  }, [members, meId]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const selected = selectedIds.map((id) => byId.get(id)).filter((m): m is Member => !!m);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => `${m.name} ${m.role} ${m.dept}`.toLowerCase().includes(q));
  }, [list, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (open) return close();
    setOpen(true);
    // Nudge the trigger into view inside scrollable modals so the anchored
    // dropdown below it is fully reachable without covering the header above.
    requestAnimationFrame(() => {
      wrapRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  // Close only on outside pointerdown or Escape — scrolling (modal or list) never closes it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const pick = (id: string) => {
    if (multiple) {
      onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
    } else {
      onChange(selectedIds.includes(id) ? [] : [id]);
      close();
    }
  };

  const removeOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(selectedIds.filter((x) => x !== id));
  };

  const shownChips = multiple && !compact ? selected.slice(0, 3) : selected.slice(0, 1);
  const overflow = selected.length - shownChips.length;

  return (
    <div ref={wrapRef}>
      {/* Header bar: label + auto-assign toggle */}
      {!hideHeader && (
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-gray-600 dark:text-zinc-400">
          <UserIcon className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" />
          {label}
        </span>
        {autoAssign && (
          <button
            type="button"
            role="switch"
            aria-checked={autoAssign.checked}
            onClick={() => autoAssign.onChange(!autoAssign.checked)}
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors',
              autoAssign.checked
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                : 'border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] text-gray-500 dark:text-zinc-400',
            )}
          >
            Auto-Assign by Role
            <span
              className={cn(
                'relative h-[18px] w-[32px] rounded-full transition-colors duration-200',
                autoAssign.checked ? 'bg-[#059669]' : 'bg-[#D8D4E8]',
              )}
            >
              <span
                className={cn(
                  'absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white dark:bg-[#111113] shadow transition-all duration-200',
                  autoAssign.checked ? 'left-[16px]' : 'left-[2px]',
                )}
              />
            </span>
          </button>
        )}
      </div>
      )}

      {/* Trigger + anchored dropdown */}
      <div className="relative">
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={toggleOpen}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleOpen();
            }
          }}
          className={cn(
            'flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] px-3 py-1.5 transition hover:border-[#6ee7b7] focus:border-[#10b981] focus:outline-none focus:ring-2 focus:ring-[#10b981]/15',
            disabled && 'cursor-not-allowed opacity-60',
            triggerClassName,
          )}
        >
          <div className={cn('flex min-w-0 flex-1 items-center gap-1.5', compact ? 'flex-nowrap' : 'flex-wrap')}>
            {shownChips.length === 0 ? (
              <span className="whitespace-nowrap text-[13px] text-gray-400 dark:text-zinc-500">{placeholder}</span>
            ) : (
              <>
                {shownChips.map((m) => (
                  <span
                    key={m.id}
                    className={cn(
                      'inline-flex min-w-0 items-center',
                      compact ? 'gap-1.5' : 'gap-2 rounded-lg border border-[#e4e4e7] dark:border-[#27272a] bg-[#fafafa] dark:bg-[#1b1b1d] px-2.5 py-1',
                    )}
                  >
                    <MemberAvatar m={m} size={compact ? 'h-5 w-5' : 'h-6 w-6'} />
                    <span className={cn('truncate text-[13px] font-semibold text-[#18181B] dark:text-[#FAFAFA]', compact ? 'min-w-0 whitespace-nowrap' : 'max-w-[140px]')}>{m.id === meId && !compact ? `Me — ${m.email || m.name}` : m.name}</span>
                    {!compact && <span className="hidden shrink-0 whitespace-nowrap rounded bg-[#e4e4e7] px-1.5 py-0.5 text-[11px] font-medium text-gray-600 dark:text-zinc-400 sm:inline">{m.role}</span>}
                    <button
                      type="button"
                      aria-label={`Remove ${m.name}`}
                      onClick={(e) => removeOne(m.id, e)}
                      className="ml-0.5 shrink-0 text-gray-400 dark:text-zinc-500 transition-colors hover:text-[#EF4444]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {overflow > 0 && (
                  <span className="shrink-0 rounded-lg bg-[#e4e4e7] px-2 py-1 text-[11px] font-semibold text-gray-600 dark:text-zinc-400">+{overflow}</span>
                )}
              </>
            )}
          </div>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500 transition-transform duration-200', open && 'rotate-180')} />
        </div>

        {/* Anchored dropdown — rendered in-flow below the trigger, never covers the header */}
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className={cn(
              'absolute top-full z-30 mt-1.5 overflow-hidden rounded-2xl border border-[#e4e4e7] dark:border-[#27272a] bg-white dark:bg-[#111113] shadow-[0_12px_30px_rgba(24,24,27,0.08)]',
              compact ? 'left-0 w-[300px] max-w-[80vw]' : 'inset-x-0',
            )}
            role="listbox"
            aria-multiselectable={multiple}
          >
            {/* Sticky search — divider only, no focus ring */}
            <div className="flex items-center gap-2.5 border-b border-[#e4e4e7] dark:border-[#27272a] px-3.5 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search member..."
                className="w-full border-0 bg-transparent text-[13px] text-[#18181B] dark:text-[#FAFAFA] shadow-none outline-none ring-0 placeholder:text-gray-400 dark:placeholder:text-zinc-500 focus:border-0 focus:outline-none focus:ring-0 focus:shadow-none focus-visible:border-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:shadow-none"
              />
            </div>

            <div className="max-h-[224px] overflow-y-auto overscroll-contain divide-y divide-[#f4f4f5] dark:divide-[#27272a]">
              {clearLabel && (
                <button
                  type="button"
                  onClick={() => { onChange([]); close(); }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] font-medium text-gray-500 dark:text-zinc-400 transition-colors hover:bg-[#f4f4f5] dark:bg-[#18181b]"
                >
                  {clearLabel}
                </button>
              )}
              {filtered.map((m) => {
                const isSelected = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => pick(m.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors',
                      isSelected ? 'bg-[#ecfdf5]' : 'hover:bg-[#f4f4f5] dark:bg-[#18181b]',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <MemberAvatar m={m} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                          {m.id === meId ? `Me — ${m.email || m.name}` : m.name}
                        </span>
                        {m.dept && <span className="block truncate text-[12.5px] text-gray-400 dark:text-zinc-500">{m.dept}</span>}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="rounded-md bg-[#f4f4f5] dark:bg-[#18181b] px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:text-zinc-400">{m.role}</span>
                      {isSelected && <Check className="h-4 w-4 text-[#10b981]" />}
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <p className="px-3.5 py-6 text-center text-[12.5px] text-gray-400 dark:text-zinc-500">
                  {list.length === 0 ? 'No team members available' : 'No members match your search'}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </div>

      {autoAssign?.hint}
    </div>
  );
}
