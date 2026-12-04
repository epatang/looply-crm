'use client';

import { useAuth } from '@/lib/auth-context';
import { DesktopSidebar, MobileSidebar } from './sidebar';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion, useScroll, useSpring } from 'motion/react';
import { TimeTrackerProvider } from '@/lib/time-tracker';
import { NotificationAlarms } from '@/components/notification-alarms';
import { ClientPortalLayout } from './client-portal-layout';
import { WorkspaceHeader, type WeekRange } from './workspace-header';
import { WorkspaceOverview } from '@/components/overview-v2';
import { homeFor } from '@/lib/roles';
import { SunsetAmbientBg } from '@/components/sunset-ambient-bg';

/** Feeds the cursor position to the hovered .card-premium for its spotlight effect. */
function useCardSpotlight() {
  useEffect(() => {
    let raf = 0;
    let activeCard: HTMLElement | null = null;
    const cardFor = (target: EventTarget | null) =>
      target instanceof Element ? (target.closest('.card-premium') as HTMLElement | null) : null;
    const onOver = (e: PointerEvent) => {
      activeCard = cardFor(e.target);
    };
    const onOut = (e: PointerEvent) => {
      const nextCard = cardFor(e.relatedTarget);
      if (nextCard !== activeCard) activeCard = nextCard;
    };
    const onMove = (e: PointerEvent) => {
      const card = activeCard;
      if (!card) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!card.isConnected) {
          activeCard = null;
          return;
        }
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
    };
    document.addEventListener('pointerover', onOver, { passive: true });
    document.addEventListener('pointerout', onOut, { passive: true });
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);
}

function BootScreen() {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-2 bg-[#f4f4f5] dark:bg-[#09090B]">
      <motion.div
        className="flex flex-col items-center"
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      >
        <div
          className="h-28 w-28 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600"
          role="status"
          aria-label="Loading workspace"
        />
        <p className="mt-1 text-lg font-bold tracking-tight text-gray-900 dark:text-zinc-100">
          LOOPLY <span className="gradient-text-animated">Workspace</span>
        </p>
        <motion.p
          className="mt-1 text-sm text-gray-500 dark:text-zinc-400"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.8, repeat: Infinity }}
        >
          Preparing your dashboard…
        </motion.p>
      </motion.div>
    </div>
  );
}

function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 200, damping: 30, restDelta: 0.001 });
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px] origin-left bg-gradient-to-r from-[#10b981] to-[#34d399]"
      style={{ scaleX }}
    />
  );
}

const PUBLIC_PATHS = ['/login', '/client-login', '/signup', '/forgot-password', '/verify-email', '/reset-password'];

export function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, role } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  // The drawer remembers the route it was opened on, so any navigation closes it automatically.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const isMobileSidebarOpen = drawerPath === pathname;
  const setIsMobileSidebarOpen = (open: boolean) => setDrawerPath(open ? pathname : null);
  const [range, setRange] = useState<WeekRange>('this');

  useCardSpotlight();

  // Public auth pages — must never be redirected to /login
  const isPublicPage = PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/meet/');

  useEffect(() => {
    if (!isMobileSidebarOpen) return;
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerPath(null);
    };
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setDrawerPath(null);
    };
    const previousOverflow = document.body.style.overflow;
    if (!desktopQuery.matches) document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    desktopQuery.addEventListener('change', closeOnDesktop);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      desktopQuery.removeEventListener('change', closeOnDesktop);
    };
  }, [isMobileSidebarOpen]);

  // Redirect to login if not authenticated and not on a public page
  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isPublicPage) {
      window.location.href = '/login';
    }
  }, [isAuthenticated, isLoading, isPublicPage]);

  useEffect(() => {
    if (isLoading || !isAuthenticated || isPublicPage) return;
    const isClientArea = pathname === '/client' || pathname.startsWith('/client/');
    if (role === 'client' && !isClientArea) router.replace('/client');
    if (role !== 'client' && isClientArea) router.replace('/');
    if (pathname === '/client-login') router.replace(role === 'client' ? '/client' : '/');
  }, [isAuthenticated, isLoading, isPublicPage, pathname, role, router]);

  if (isLoading) return <BootScreen />;

  // Public pages render standalone (no sidebar/header)
  if (isPublicPage) return <>{children}</>;

  // If not authenticated, show nothing (redirect will happen)
  if (!isAuthenticated) return null;

  if (role === 'client') {
    const isClientArea = pathname === '/client' || pathname.startsWith('/client/');
    return isClientArea ? <ClientPortalLayout>{children}</ClientPortalLayout> : null;
  }

  const isHome = pathname === homeFor(role);
  const openMenu = () => setIsMobileSidebarOpen(true);

  return (
    <TimeTrackerProvider>
      <NotificationAlarms />
      <ScrollProgress />
      <SunsetAmbientBg />
      <div className="relative z-10 flex min-h-screen gap-3 overflow-x-clip bg-[#f4f4f5]/80 dark:bg-[#09090B] p-2 sm:gap-4 sm:p-4">
        <DesktopSidebar />
        <MobileSidebar open={isMobileSidebarOpen} onClose={() => setIsMobileSidebarOpen(false)} />

        {/* Main floating workspace — the only header lives inside this card */}
        <div className="min-w-0 flex-1 overflow-x-clip rounded-[20px] lg:ml-[266px] border border-[#e4e4e7] dark:border-[#27272a] bg-white/95 dark:bg-[#111113] shadow-[0_8px_30px_rgba(24,24,27,0.04)] sm:rounded-[24px]">
          {isHome ? (
            <WorkspaceHeader onOpenMenu={openMenu} range={range} onRangeChange={setRange} />
          ) : (
            <WorkspaceHeader compact onOpenMenu={openMenu} />
          )}
          <motion.main
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="min-w-0 p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-6"
          >
            {isHome && <WorkspaceOverview range={range} />}
            {children}
          </motion.main>
        </div>
      </div>
    </TimeTrackerProvider>
  );
}
