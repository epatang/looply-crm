'use client';

import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { cn } from '@/lib/utils';

/**
 * Thumbnail for attendance verification photos. These endpoints are auth-protected,
 * so the image is fetched as a blob (shared react-query cache with the zoom dialog)
 * and rendered via an object URL. Falls back to a "No Photo" label / skeleton.
 */
export function ProtectedThumb({
  url,
  onSelect,
  className,
  imgClassName,
}: {
  url: string | null | undefined;
  onSelect?: (url: string) => void;
  className?: string;
  imgClassName?: string;
}) {
  const photoQuery = useQuery({
    queryKey: ['attendance-photo', url],
    queryFn: () => api.get(url!, { responseType: 'blob' }).then((response) => response.data as Blob),
    enabled: !!url,
    staleTime: 5 * 60 * 1000,
  });
  const objectUrl = useMemo(
    () => (photoQuery.data ? URL.createObjectURL(photoQuery.data) : ''),
    [photoQuery.data],
  );
  useEffect(() => {
    if (!objectUrl) return;
    return () => URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);

  if (!url) {
    return <span className={cn('text-[11px] font-medium text-slate-300 dark:text-zinc-600', className)}>No Photo</span>;
  }
  if (!objectUrl) {
    return <span className={cn('block animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800', className)} aria-label="Loading photo" />;
  }
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={objectUrl} alt="Attendance verification" className={cn('h-full w-full object-cover', imgClassName)} />
  );
  if (!onSelect) return <span className={cn('block overflow-hidden', className)}>{img}</span>;
  return (
    <button
      type="button"
      onClick={() => onSelect(url)}
      aria-label="View verification photo"
      className={cn('block overflow-hidden transition hover:opacity-80', className)}
    >
      {img}
    </button>
  );
}
