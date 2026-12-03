'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, ChevronDown, Search, User as UserIcon, X } from 'lucide-react';
import { CharacterAvatar } from '@/components/ui/character-avatar';
import { avatarSrc, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Member {
  id: string;
  name: string;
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
    role: roleNamesOf(u)[0] ?? u.employeeProfile?.designation ?? u.primaryRole ?? 'Member',
    dept: u.department?.name ?? u.departmentName ?? '',
    avatar: avatarSrc(u.avatar),
  };
}

function MemberAvatar({ m, size = 'h-7 w-7' }: { m: Member; size?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F3F1FA]', size)}>
      {m.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={m.avatar} alt="" className="h-full w-full object-cover" />
      ) : (
        <CharacterAvatar name={m.name} />
      )}
    </span>
  );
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
}: AssigneePopoverSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => members.map(toMember), [members]);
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
    setPos(null);
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (open) return close();
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Flip upward when there isn't ~280px of room below (scrollable modals).
    const openUp = rect.bottom + 290 > window.innerHeight && rect.top > 290;
    const top = openUp ? Math.max(8, rect.top - 280 - 6) : rect.bottom + 6;
    setPos({ top, left: rect.left, width: rect.width });
    setOpen(true);
  };

  // Close on outside click (backdrop), Escape, scroll and resize.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onScroll = () => close();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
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

  const shownChips = multiple ? selected.slice(0, 3) : selected.slice(0, 1);
  const overflow = selected.length - shownChips.length;

  return (
    <div>
      {/* Header bar: label + auto-assign toggle */}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-gray-600">
          <UserIcon className="h-3.5 w-3.5 text-gray-400" />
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
                : 'border-[#E5E1F2] bg-[#F8F7FC] text-gray-500',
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
                  'absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-all duration-200',
                  autoAssign.checked ? 'left-[16px]' : 'left-[2px]',
                )}
              />
            </span>
          </button>
        )}
      </div>

      {/* Trigger */}
      <div ref={triggerRef} className="relative">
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
            'flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#E5E1F2] bg-white px-3 py-1.5 transition hover:border-[#C4B5FD] focus:border-[#6D5DF6] focus:outline-none focus:ring-2 focus:ring-[#6D5DF6]/15',
            disabled && 'cursor-not-allowed opacity-60',
          )}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {shownChips.length === 0 ? (
              <span className="text-[13px] text-gray-400">{placeholder}</span>
            ) : (
              <>
                {shownChips.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#ECEAF4] bg-[#F8F7FC] px-2.5 py-1"
                  >
                    <MemberAvatar m={m} size="h-6 w-6" />
                    <span className="max-w-[140px] truncate text-[13px] font-semibold text-[#18181B]">{m.name}</span>
                    <span className="hidden rounded bg-[#ECEAF4] px-1.5 py-0.5 text-[11px] font-medium text-gray-600 sm:inline">{m.role}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${m.name}`}
                      onClick={(e) => removeOne(m.id, e)}
                      className="ml-0.5 text-gray-400 transition-colors hover:text-[#EF4444]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {overflow > 0 && (
                  <span className="rounded-lg bg-[#ECEAF4] px-2 py-1 text-[11px] font-semibold text-gray-600">+{overflow}</span>
                )}
              </>
            )}
          </div>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-400 transition-transform duration-200', open && 'rotate-180')} />
        </div>

        {/* Floating popover — portaled so scrollable modals never clip it */}
        {open && pos && typeof document !== 'undefined' && createPortal(
          <>
            <div className="fixed inset-0 z-[10000]" onClick={close} />
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="fixed z-[10001] overflow-hidden rounded-2xl border border-[#E5E1F2] bg-white shadow-[0_14px_34px_rgba(24,20,50,0.10)]"
              style={{ top: pos.top, left: pos.left, width: pos.width }}
              role="listbox"
              aria-multiselectable={multiple}
            >
              {/* Sticky search */}
              <div className="flex items-center gap-2.5 border-b border-[#F1EFF8] px-3.5 py-2.5">
                <Search className="h-4 w-4 shrink-0 text-gray-400" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Search member..."
                  className="w-full bg-transparent text-[13px] text-[#18181B] outline-none placeholder:text-gray-400"
                />
              </div>

              <div className="max-h-[224px] overflow-y-auto divide-y divide-[#F5F4FA]">
                {clearLabel && (
                  <button
                    type="button"
                    onClick={() => { onChange([]); close(); }}
                    className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] font-medium text-gray-500 transition-colors hover:bg-[#F7F5FD]"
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
                        isSelected ? 'bg-[#F5F3FF]' : 'hover:bg-[#F7F5FD]',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <MemberAvatar m={m} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold text-[#18181B]">{m.name}</span>
                          {m.dept && <span className="block truncate text-[12.5px] text-gray-400">{m.dept}</span>}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="rounded-md bg-[#F3F2F8] px-2 py-0.5 text-[11px] font-medium text-gray-600">{m.role}</span>
                        {isSelected && <Check className="h-4 w-4 text-[#6D5DF6]" />}
                      </span>
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <p className="px-3.5 py-6 text-center text-[12.5px] text-gray-400">
                    {list.length === 0 ? 'No team members available' : 'No members match your search'}
                  </p>
                )}
              </div>
            </motion.div>
          </>,
          document.body,
        )}
      </div>

      {autoAssign?.hint}
    </div>
  );
}
