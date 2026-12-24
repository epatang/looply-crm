'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, LoaderCircle, ScanFace, X } from 'lucide-react';
import api from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { errorMessage, useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { useEyeBlinkLiveness } from './attendance/liveness';

const SCAN_KEYFRAMES = `
@keyframes liveness-scan-y {
  0%, 100% { top: 16%; }
  50% { top: 80%; }
}
@keyframes liveness-pulse-dot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
`;

function grabFrame(video: HTMLVideoElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('Could not prepare the camera image.'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not capture the camera image.'))),
      'image/jpeg',
      0.86,
    );
  });
}

export default function AttendanceCamera({
  action,
  onClose,
  onComplete,
  onSync,
}: {
  action: 'check-in' | 'check-out';
  onClose: () => void;
  onComplete: (today: unknown) => void;
  /** Called after a rejected punch (4xx) so the page re-fetches the real session state. */
  onSync: () => void;
}) {
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedBlobRef = useRef<Blob | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState('');
  const isCheckIn = action === 'check-in';
  const liveness = useEyeBlinkLiveness(videoRef, isCheckIn && ready && !capturedUrl);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let active = true;
    const openCamera = async () => {
      if (!window.isSecureContext && window.location.hostname !== 'localhost') {
        setCameraError('Camera access requires a secure HTTPS connection.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('This browser does not support camera access.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch (error) {
        if (!active) return;
        const name = (error as DOMException)?.name;
        setCameraError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : name === 'NotFoundError'
            ? 'No camera was found on this device.'
            : 'Could not open the camera. Check that it is not being used by another app.');
      }
    };
    void openCamera();
    return () => {
      active = false;
      stopCamera();
    };
  }, [stopCamera]);

  // Blink passed → freeze the verification frame, stop the webcam, unlock punch.
  useEffect(() => {
    if (!liveness.passed || capturedBlobRef.current) return;
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    void grabFrame(video).then((blob) => {
      capturedBlobRef.current = blob;
      setCapturedUrl(URL.createObjectURL(blob));
      stopCamera();
    }).catch(() => {
      setCameraError('Could not capture the verification photo. Please try again.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveness.passed]);

  useEffect(() => () => {
    if (capturedUrl) URL.revokeObjectURL(capturedUrl);
  }, [capturedUrl]);

  const close = () => {
    stopCamera();
    onClose();
  };

  const capture = async () => {
    setSaving(true);
    setCameraError('');
    try {
      let photo: Blob;
      if (isCheckIn) {
        if (!capturedBlobRef.current) {
          setCameraError('Complete the eye-blink liveness check before punching in.');
          return;
        }
        photo = capturedBlobRef.current;
      } else {
        const video = videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight) {
          setCameraError('The camera is still starting. Please try again in a moment.');
          return;
        }
        photo = await grabFrame(video);
      }
      const formData = new FormData();
      formData.append('photo', photo, 'attendance.jpg');
      const response = await api.post(`/attendance/${action}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      stopCamera();
      if (response.data?.notice) toast.info('Attendance synced', response.data.message);
      // Success feedback (times + hours) is rendered by the parent page so the
      // punch-in/out toast can include the exact IST punch window.
      onComplete(response.data);
    } catch (error) {
      const message = errorMessage(error, 'Could not save your attendance.');
      const status = (error as { response?: { status?: number } })?.response?.status;
      toast.error('Attendance was not saved', message);
      // A 4xx means the request no longer matches the server state: release the
      // camera and re-sync the buttons instead of leaving the user stuck here.
      if (status && status >= 400 && status < 500) {
        stopCamera();
        onSync();
        return;
      }
      setCameraError(message);
    } finally {
      setSaving(false);
    }
  };

  const punchReady = isCheckIn ? !!capturedUrl : ready;
  const livenessBadge = liveness.status === 'passed'
    ? 'bg-emerald-500/90 text-white'
    : liveness.status === 'error'
      ? 'bg-rose-500/90 text-white'
      : 'bg-cyan-400/90 text-slate-950';

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="attendance-camera-title">
      <style>{SCAN_KEYFRAMES}</style>
      <div className="w-[95vw] sm:w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111113] shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h2 id="attendance-camera-title" className="font-semibold text-gray-900 dark:text-zinc-100">
              {isCheckIn ? 'Verify Punch In — Biometric Liveness Check' : `Verify ${action === 'check-out' ? 'punch out' : 'punch in'}`}
            </h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
              {isCheckIn
                ? 'Please look directly into the camera and blink your eyes to securely verify your identity.'
                : 'Take a current photo to securely record this attendance action.'}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close camera" onClick={close}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="space-y-4 p-5">
          <div className={cn('relative overflow-hidden rounded-xl bg-slate-950', isCheckIn ? 'aspect-video border border-slate-800' : 'aspect-[4/3]')}>
            <video ref={videoRef} className={cn('h-full w-full object-cover', capturedUrl && 'opacity-0')} autoPlay muted playsInline />
            {capturedUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={capturedUrl} alt="Blink-verified attendance capture" className="absolute inset-0 h-full w-full object-cover" />
            )}

            {!ready && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white/80">
                <LoaderCircle className="h-6 w-6 animate-spin" />
                Opening camera…
              </div>
            )}

            {isCheckIn && ready && !capturedUrl && (
              <>
                {/* Digital scan mesh */}
                <div
                  className="pointer-events-none absolute inset-0 opacity-60"
                  style={{
                    backgroundImage:
                      'linear-gradient(rgba(16,185,129,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(16,185,129,0.07) 1px, transparent 1px)',
                    backgroundSize: '28px 28px',
                  }}
                />
                {/* Neon red framing brackets */}
                {(['left-5 top-5 border-l-4 border-t-4 rounded-tl-xl', 'right-5 top-5 border-r-4 border-t-4 rounded-tr-xl', 'left-5 bottom-5 border-l-4 border-b-4 rounded-bl-xl', 'right-5 bottom-5 border-r-4 border-b-4 rounded-br-xl'] as const).map((cls) => (
                  <span key={cls} className={cn('pointer-events-none absolute h-9 w-9 border-red-500', cls)} style={{ boxShadow: '0 0 12px rgba(239,68,68,0.55)' }} />
                ))}
                {/* Green scanning laser across eye level */}
                <div
                  className="pointer-events-none absolute left-0 right-0 h-0.5 bg-emerald-400"
                  style={{ animation: 'liveness-scan-y 2.6s ease-in-out infinite', boxShadow: '0 0 14px 2px rgba(16,185,129,0.8)' }}
                />
                {/* HUD badges */}
                <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white backdrop-blur-sm">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" style={{ animation: 'liveness-pulse-dot 1.2s ease-in-out infinite' }} />
                  Live camera • 1080p
                </span>
                <span className={cn('absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur-sm', livenessBadge)}>
                  {liveness.status === 'passed' ? <Check className="h-3 w-3" /> : <ScanFace className="h-3 w-3" />}
                  {liveness.status === 'passed' ? 'Liveness Passed' : liveness.status === 'error' ? 'Liveness Error' : 'Blink Detection Active...'}
                </span>
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                  Keep face centered inside frame
                </span>
              </>
            )}

            {isCheckIn && capturedUrl && (
              <span className="absolute left-1/2 top-3 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-emerald-500/90 px-3 py-1 text-[11px] font-bold text-white shadow-lg">
                <Check className="h-3.5 w-3.5" />✓ Liveness Check: 100% Passed • Verified
              </span>
            )}

            {!isCheckIn && ready && <span className="absolute bottom-3 left-3 rounded-full bg-black/50 px-2.5 py-1 text-xs text-white">Live camera</span>}
          </div>

          {isCheckIn && !capturedUrl && (
            <p className={cn(
              'flex items-center gap-2 rounded-lg px-3 py-2 text-sm',
              liveness.status === 'passed'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                : liveness.status === 'error'
                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                  : 'bg-cyan-50 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300',
            )}>
              {liveness.status === 'loading' || liveness.status === 'scanning'
                ? <ScanFace className="h-4 w-4 shrink-0 animate-pulse" />
                : liveness.status === 'passed'
                  ? <Check className="h-4 w-4 shrink-0" />
                  : <X className="h-4 w-4 shrink-0" />}
              {liveness.message}
            </p>
          )}

          {cameraError && <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-400">{cameraError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button
              type="button"
              onClick={capture}
              disabled={!punchReady || saving || (isCheckIn && liveness.status === 'error')}
              className="gradient-brand-btn text-white"
            >
              {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <><Camera className="h-4 w-4" /><Check className="h-4 w-4" /></>}
              {saving ? 'Saving…' : isCheckIn ? (capturedUrl ? '✓ Capture and Punch' : 'Complete Blink Check to Punch') : 'Capture and punch'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
