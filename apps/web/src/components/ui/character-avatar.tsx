'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/user-avatar';

/**
 * Deterministic illustrated character avatar, used whenever a person has no
 * uploaded photo. The same name always yields the same character.
 */

type Gender = 'female' | 'male';

const SKIN = ['#F9D7C0', '#F1C3A1', '#E0A98A', '#C68863', '#9C6644'];
const HAIR = ['#2B1B17', '#4A2F27', '#7A4A2A', '#B5651D', '#1F2937', '#8E6A4F'];
const OUTFIT = ['#34d399', '#F9A8D4', '#86EFAC', '#FCD34D', '#93C5FD', '#FDBA74', '#6ee7b7'];
const BG = ['#ecfdf5', '#FCE7F3', '#DCFCE7', '#FEF3C7', '#DBEAFE', '#FFEDD5', '#E0F2FE'];

const FEMALE_NAMES = new Set([
  'priya', 'pooja', 'neha', 'anjali', 'sneha', 'riya', 'divya', 'kavya', 'shreya', 'simran', 'aisha', 'sara',
  'sarah', 'emma', 'olivia', 'ananya', 'isha', 'nisha', 'meera', 'sonia', 'kajal', 'ritu', 'swati', 'tanvi',
  'jane', 'mary', 'lisa', 'anna', 'sakshi', 'shruti', 'preeti', 'deepika', 'khushi', 'payal', 'komal', 'aarti',
  'jyoti', 'monika', 'radhika', 'sunita', 'kiran', 'pallavi', 'megha', 'nikita', 'shweta', 'aditi', 'diya',
  'sophia', 'mia', 'ava', 'emily', 'grace', 'chloe', 'zara', 'fatima', 'ayesha', 'sana', 'heena', 'rekha',
]);
const MALE_ENDINGS_EXCEPTIONS = new Set(['aditya', 'krishna', 'ravi', 'hari', 'shiva', 'surya', 'rishi', 'sunny', 'bhanu', 'manu', 'raja', 'joshua', 'luca', 'nikola', 'andrea']);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function genderOf(name: string, gender?: string | null): Gender {
  const g = (gender ?? '').trim().toLowerCase();
  if (g.startsWith('f') || g === 'woman') return 'female';
  if (g.startsWith('m') || g === 'man') return 'male';
  const first = name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (FEMALE_NAMES.has(first)) return 'female';
  if (MALE_ENDINGS_EXCEPTIONS.has(first)) return 'male';
  return /(a|i|ee|ya|ika|ini)$/.test(first) && first.length > 2 ? 'female' : 'male';
}

interface CharacterAvatarProps {
  name: string;
  gender?: string | null;
  className?: string;
}

export function CharacterAvatar({ name, gender, className }: CharacterAvatarProps) {
  const clipId = `ca-${useId().replace(/:/g, '')}`;
  const h = hash(name.trim().toLowerCase() || 'member');
  const pick = <T,>(arr: T[], salt: number) => arr[(h >>> salt) % arr.length];
  const sex = genderOf(name, gender);
  const skin = pick(SKIN, 1);
  const hair = pick(HAIR, 4);
  const outfit = pick(OUTFIT, 7);
  const bg = pick(BG, 10);
  const style = (h >>> 13) % 3;
  const glasses = (h >>> 16) % 4 === 0;
  const beard = sex === 'male' && (h >>> 18) % 5 === 0;

  return (
    <svg viewBox="0 0 64 64" className={cn('block h-full w-full', className)} role="img" aria-label={name}>
      <defs>
        <clipPath id={clipId}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width="64" height="64" fill={bg} />

        {/* Back hair (female long / bob) */}
        {sex === 'female' && style !== 2 && (
          <path d={style === 0 ? 'M17 30 C17 12 47 12 47 30 L48 52 C40 56 24 56 16 52 Z' : 'M18 30 C18 13 46 13 46 30 L46 42 C40 45 24 45 18 42 Z'} fill={hair} />
        )}

        {/* Shoulders + neck */}
        <path d="M10 66 C10 51 20 45 32 45 C44 45 54 51 54 66 Z" fill={outfit} />
        <path d="M26 46 C28 50 36 50 38 46" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
        <rect x="28" y="37" width="8" height="9" rx="3" fill={skin} />

        {/* Head */}
        <ellipse cx="32" cy="28" rx="11.5" ry="12.5" fill={skin} />
        <ellipse cx="20.6" cy="29" rx="1.8" ry="2.6" fill={skin} />
        <ellipse cx="43.4" cy="29" rx="1.8" ry="2.6" fill={skin} />

        {/* Front hair */}
        {sex === 'female' ? (
          <>
            {style === 2 && <circle cx="32" cy="13" r="5.5" fill={hair} />}
            <path d="M20 29 C18.5 14 45.5 14 44 29 C41 23 36.5 19.5 30 20.5 C25.5 21.5 22.2 24.5 20 29 Z" fill={hair} />
          </>
        ) : style === 0 ? (
          <path d="M20.5 26 C20 14.5 44 14.5 43.5 26 C40.5 21.5 36 19.8 32 19.8 C27.5 19.8 23.5 21.5 20.5 26 Z" fill={hair} />
        ) : style === 1 ? (
          <path d="M20.5 27 C19 13.5 45 12.5 43.5 26 C40 20.5 33.5 18.8 26 21.8 C23.8 22.8 22 24.5 20.5 27 Z" fill={hair} />
        ) : (
          <g fill={hair}>
            {[22, 26.5, 31, 35.5, 40].map((cx, i) => (
              <circle key={cx} cx={cx} cy={i % 2 ? 17.5 : 19.5} r="4.6" />
            ))}
          </g>
        )}

        {/* Beard */}
        {beard && <path d="M22 31 C22 41 27 44 32 44 C37 44 42 41 42 31 C39 36 36 37 32 37 C28 37 25 36 22 31 Z" fill={hair} opacity="0.9" />}

        {/* Face */}
        <circle cx="27.5" cy="29" r="1.45" fill="#18181b" />
        <circle cx="36.5" cy="29" r="1.45" fill="#18181b" />
        <circle cx="25" cy="33.2" r="1.9" fill="#f43f5e" opacity="0.28" />
        <circle cx="39" cy="33.2" r="1.9" fill="#f43f5e" opacity="0.28" />
        <path d="M28.6 34.2 Q32 37.2 35.4 34.2" fill="none" stroke="#7A3E2E" strokeWidth="1.4" strokeLinecap="round" />

        {glasses && (
          <g fill="none" stroke="#18181b" strokeWidth="1.1">
            <circle cx="27.5" cy="29" r="3.6" />
            <circle cx="36.5" cy="29" r="3.6" />
            <path d="M31.1 29 H32.9" />
          </g>
        )}
      </g>
    </svg>
  );
}

interface MemberAvatarProps {
  name: string;
  /** Uploaded photo URL/path — when present the real photo is shown. */
  src?: string | null;
  gender?: string | null;
  className?: string;
}

/**
 * Profile photo when the member has uploaded one, otherwise the deterministic
 * illustrated character — used across the dashboard avatar stacks.
 */
export function MemberAvatar({ name, src, gender, className }: MemberAvatarProps) {
  if (src) {
    return <UserAvatar name={name} src={src} className={className} />;
  }
  return (
    <span className={cn('relative flex h-full w-full items-center justify-center overflow-hidden rounded-full', className)}>
      <CharacterAvatar name={name} gender={gender} className="h-full w-full" />
    </span>
  );
}
