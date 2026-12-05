'use client';

import { useEffect, useState } from 'react';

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

function autoIndex(): number {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h >= 6 && h < 12) return 0;
  if (h >= 12 && h < 16) return 1;
  if (h >= 16 && h < 20) return 2;
  return 3;
}

export function SunsetAmbientBg() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(autoIndex());
    const t = setInterval(() => setIdx(autoIndex()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center transition-all duration-1000 ease-in-out dark:hidden"
      style={{ background: PALETTES[idx] }}
    />
  );
}
