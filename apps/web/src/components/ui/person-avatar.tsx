'use client';

import { cn } from '@/lib/utils';
import { avatarSrc } from '@/lib/format';
import { CharacterAvatar } from '@/components/ui/character-avatar';
import { UserAvatar } from '@/components/ui/user-avatar';

interface PersonAvatarProps {
  name: string;
  /** Raw avatar value from the API (path or absolute URL). */
  src?: string | null;
  gender?: string | null;
  className?: string;
  textClassName?: string;
}

/**
 * Person avatar: the uploaded photo when one exists, otherwise the
 * deterministic illustrated character (never a monogram).
 */
export function PersonAvatar({ name, src, gender, className, textClassName }: PersonAvatarProps) {
  const url = avatarSrc(src);
  if (url) {
    return <UserAvatar name={name} src={url} className={className} textClassName={textClassName} />;
  }
  return (
    <span className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-full', className)}>
      <CharacterAvatar name={name} gender={gender} className="h-full w-full" />
    </span>
  );
}
