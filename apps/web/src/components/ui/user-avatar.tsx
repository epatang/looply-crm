'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { avatarSrc } from '@/lib/format';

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

interface UserAvatarProps {
  name?: string;
  /** Raw avatar value from the API (path or absolute URL). */
  src?: string | null;
  className?: string;
  /** Classes for the initials label (size/weight). */
  textClassName?: string;
}

/**
 * Clean circular avatar: real profile photo when available (with broken-URL
 * fallback), otherwise a matte pastel monogram — never a cartoon face.
 */
export function UserAvatar({ name = '', src, className, textClassName }: UserAvatarProps) {
  const [badSrc, setBadSrc] = useState<string | null>(null);
  const url = avatarSrc(src);
  const showImg = !!url && badSrc !== url;
  return (
    <span
      title={name || undefined}
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full',
        showImg ? 'bg-[#f4f4f5] dark:bg-[#18181b]' : tintFor(name || '?'),
        className,
      )}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url!} alt={name || ''} onError={() => setBadSrc(url)} className="h-full w-full object-cover" />
      ) : (
        <span className={cn('font-bold uppercase leading-none', textClassName ?? 'text-[10px]')}>
          {monogram(name) || '?'}
        </span>
      )}
    </span>
  );
}
