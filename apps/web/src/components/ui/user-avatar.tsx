'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { avatarSrc, fullName, formatDisplayName } from '@/lib/format';

const TINTS = [
  'bg-[#ecfdf5] text-[#059669]',
  'bg-[#E0F2FE] text-[#0284C7]',
  'bg-[#FCE7F3] text-[#DB2777]',
  'bg-[#DCFCE7] text-[#059669]',
  'bg-[#FEF3C7] text-[#D97706]',
];

/** Stable pastel tint per name so the same person always gets the same monogram. */
function tintFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

function monogram(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, { box: string; text: string }> = {
  xs: { box: 'h-5 w-5', text: 'text-[8px]' },
  sm: { box: 'h-7 w-7', text: 'text-[9px]' },
  md: { box: 'h-9 w-9', text: 'text-[10px]' },
  lg: { box: 'h-11 w-11', text: 'text-xs' },
  xl: { box: 'h-16 w-16', text: 'text-lg' },
};

export interface AvatarUser {
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
  avatar?: string | null;
  avatarUrl?: string | null;
}

interface UserAvatarProps {
  /** Pass a user-ish object; avatar + name are derived automatically. */
  user?: AvatarUser | null;
  name?: string;
  /** Raw avatar value from the API (path or absolute URL). */
  src?: string | null;
  size?: AvatarSize;
  showOnlineDot?: boolean;
  className?: string;
  /** Classes for the initials label (size/weight). */
  textClassName?: string;
}

/**
 * Clean circular avatar: real profile photo when available (with broken-URL
 * fallback), otherwise a matte pastel monogram — never a cartoon face.
 */
export function UserAvatar({ user, name, src, size, showOnlineDot, className, textClassName }: UserAvatarProps) {
  const [badSrc, setBadSrc] = useState<string | null>(null);
  const rawName = name ?? (user ? (fullName(user as any) !== '—' ? fullName(user as any) : user.name || '') : '');
  const resolvedName = formatDisplayName(rawName);
  const resolvedSrc = src ?? user?.avatar ?? user?.avatarUrl ?? null;
  const url = avatarSrc(resolvedSrc);
  const showImg = !!url && badSrc !== url;
  const sizeCls = size ? SIZE_CLASSES[size] : null;
  return (
    <span
      title={resolvedName || undefined}
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-visible rounded-full',
        showImg ? 'bg-[#f4f4f5] dark:bg-[#18181b]' : tintFor(resolvedName || '?'),
        sizeCls?.box,
        className,
      )}
    >
      <span className={cn('flex h-full w-full items-center justify-center overflow-hidden rounded-full', showImg ? '' : '')}>
        {showImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url!} alt={resolvedName || ''} onError={() => setBadSrc(url)} className="h-full w-full object-cover" />
        ) : (
          <span className={cn('font-bold uppercase leading-none', textClassName ?? sizeCls?.text ?? 'text-[10px]')}>
            {monogram(resolvedName) || '?'}
          </span>
        )}
      </span>
      {showOnlineDot && (
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#111113]" />
      )}
    </span>
  );
}
