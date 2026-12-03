'use client';

import { motion } from 'motion/react';

/** Animated isometric empty-state illustration — floating boards + orbiting cards. */
function EmptyArt() {
  return (
    <svg viewBox="0 0 220 150" className="h-36 w-52" fill="none" aria-hidden>
      {/* pulse rings */}
      <circle cx="110" cy="78" r="46" stroke="#A7F3D0" strokeWidth="1.5" opacity="0.7">
        <animate attributeName="r" values="40;52;40" dur="3s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.8;0.15;0.8" dur="3s" repeatCount="indefinite" />
      </circle>
      <circle cx="110" cy="78" r="46" stroke="#6EE7B7" strokeWidth="1" opacity="0.5">
        <animate attributeName="r" values="46;60;46" dur="3s" begin="1s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.5;0.1;0.5" dur="3s" begin="1s" repeatCount="indefinite" />
      </circle>
      {/* isometric board */}
      <motion.g animate={{ y: [0, -4, 0] }} transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}>
        <path d="M60 62 L110 38 L160 62 L110 86 Z" fill="#ECFDF5" stroke="#10B981" strokeWidth="1.5" />
        <path d="M60 62 L110 86 L110 112 L60 88 Z" fill="#D1FAE5" stroke="#10B981" strokeWidth="1.5" />
        <path d="M160 62 L110 86 L110 112 L160 88 Z" fill="#A7F3D0" stroke="#059669" strokeWidth="1.5" />
      </motion.g>
      {/* orbiting task cards */}
      <motion.g animate={{ y: [0, -7, 0], rotate: [0, 2, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}>
        <rect x="128" y="18" width="52" height="34" rx="7" fill="white" stroke="#E2E8F0" strokeWidth="1.5" />
        <rect x="136" y="26" width="24" height="5" rx="2.5" fill="#10B981" opacity="0.85" />
        <rect x="136" y="35" width="36" height="4" rx="2" fill="#CBD5E1" />
        <circle cx="168" cy="44" r="6" fill="#F59E0B" opacity="0.9" />
      </motion.g>
      <motion.g animate={{ y: [0, 6, 0], rotate: [0, -2, 0] }} transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}>
        <rect x="40" y="96" width="48" height="32" rx="7" fill="white" stroke="#E2E8F0" strokeWidth="1.5" />
        <rect x="48" y="104" width="20" height="5" rx="2.5" fill="#71717a" opacity="0.85" />
        <rect x="48" y="113" width="32" height="4" rx="2" fill="#CBD5E1" />
        <circle cx="76" cy="120" r="5" fill="#10B981" opacity="0.9" />
      </motion.g>
      {/* sparkles */}
      <motion.path d="M52 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#FBBF24"
        animate={{ opacity: [0.4, 1, 0.4], scale: [0.8, 1.1, 0.8] }} transition={{ duration: 2.4, repeat: Infinity }} style={{ transformOrigin: '54px 34px' }} />
      <motion.path d="M176 88 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 z" fill="#34D399"
        animate={{ opacity: [0.4, 1, 0.4], scale: [0.8, 1.1, 0.8] }} transition={{ duration: 2.8, repeat: Infinity, delay: 0.8 }} style={{ transformOrigin: '178px 92px' }} />
    </svg>
  );
}

export function AnimatedEmptyState({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col items-center justify-center px-6 py-12 text-center"
    >
      <EmptyArt />
      <p className="mt-4 text-sm font-bold text-slate-700">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-xs text-slate-400">{hint}</p>}
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_-6px_rgba(5,150,105,0.5)] transition hover:bg-emerald-700 active:scale-[0.98]"
        >
          {actionLabel}
        </button>
      )}
    </motion.div>
  );
}
