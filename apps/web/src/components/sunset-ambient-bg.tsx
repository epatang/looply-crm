'use client';

import { useEffect, useState } from 'react';
import { Sunrise } from 'lucide-react';
import { cn } from '@/lib/utils';

const PALETTES = [
  // Morning Daylight (06:00 – 11:59)
  'linear-gradient(160deg, #ECFDF5 0%, #E0F2FE 42%, #FFFFFF 100%)',
  // Afternoon Crisp (12:00 – 15:59)
  'linear-gradient(160deg, #F0FDF4 0%, #FEF9C3 42%, #FFFFFF 100%)',
  // Golden Hour & Sunset (16:00 – 19:59)
  'linear-gradient(160deg, #FFEDD5 0%, #FED7AA 32%, #FCE7F3 65%, #FFFFFF 100%)',
  // Twilight Dusk (20:00 – 05:59)
  'linear-gradient(160deg, #E0E7FF 0%, #F3E8FF 45%, #FFFFFF 100%)',
];

const PHASES = ['Morning', 'Afternoon', 'Sunset', 'Dusk'];
const MODE_LABELS = ['Auto', ...PHASES];

function autoIndex(): number {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h >= 6 && h < 12) return 0;
  if (h >= 12 && h < 16) return 1;
  if (h >= 16 && h < 20) return 2;
  return 3;
}

type Mode = 'auto' | 0 | 1 | 2 | 3;

export function SunsetAmbientBg() {
  const [mode, setMode] = useState<Mode>('auto');
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const sync = () => setIdx(mode === 'auto' ? autoIndex() : mode);
    sync();
    const t = setInterval(sync, 60 * 1000);
    return () => clearInterval(t);
  }, [mode]);

  const cycle = () => setMode((m) => {
    const order: Mode[] = ['auto', 0, 1, 2, 3];
    return order[(order.indexOf(m) + 1) % order.length];
  });

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center transition-all duration-1000 ease-in-out dark:hidden"
        style={{ background: PALETTES[idx] }}
      />
      <button
        type="button"
        onClick={cycle}
        title="Preview time-of-day ambient theme"
        className={cn(
          'fixed bottom-4 right-4 z-[70] flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 shadow-lg backdrop-blur transition hover:text-emerald-700 dark:hidden',
        )}
      >
        <Sunrise className="h-3 w-3 text-amber-500" />
        {mode === 'auto' ? 'Auto' : PHASES[mode]}
      </button>
    </>
  );
}
