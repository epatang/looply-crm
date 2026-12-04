'use client';

import { useEffect, useState } from 'react';

const PALETTES = [
  // Morning Daylight (06:00 – 11:59)
  'radial-gradient(ellipse 85% 55% at 50% -10%, rgba(209, 250, 229, 0.55) 0%, rgba(224, 242, 254, 0.30) 45%, rgba(255, 255, 255, 0) 80%)',
  // Afternoon Crisp (12:00 – 15:59)
  'radial-gradient(ellipse 85% 55% at 50% -10%, rgba(236, 253, 245, 0.65) 0%, rgba(254, 249, 195, 0.22) 48%, rgba(255, 255, 255, 0) 80%)',
  // Golden Hour & Sunset (16:00 – 19:29)
  'radial-gradient(ellipse 90% 60% at 50% -8%, rgba(254, 215, 170, 0.55) 0%, rgba(253, 186, 116, 0.32) 32%, rgba(251, 207, 232, 0.25) 60%, rgba(255, 255, 255, 0) 85%)',
  // Twilight Dusk (19:30 – 05:59)
  'radial-gradient(ellipse 85% 55% at 50% -10%, rgba(224, 231, 255, 0.52) 0%, rgba(243, 232, 255, 0.30) 48%, rgba(255, 255, 255, 0) 80%)',
];

function paletteIndex(): number {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h >= 6 && h < 12) return 0;
  if (h >= 12 && h < 16) return 1;
  if (h >= 16 && h < 19.5) return 2;
  return 3;
}

export function SunsetAmbientBg() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(paletteIndex());
    const t = setInterval(() => setIdx(paletteIndex()), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <style>{`
        @keyframes sunsetDrift {
          0% { transform: translate3d(0, 0, 0) scale(1); opacity: 0.85; }
          100% { transform: translate3d(0, -2.5%, 0) scale(1.04); opacity: 1; }
        }
      `}</style>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 hidden transition-all duration-[2000ms] ease-in-out dark:hidden"
        style={{ background: PALETTES[idx] }}
      >
        <div
          className="absolute inset-0"
          style={{ background: PALETTES[idx], animation: 'sunsetDrift 18s ease-in-out infinite alternate' }}
        />
      </div>
    </>
  );
}
