'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Fingerprint, LoaderCircle, ScanFace, X } from 'lucide-react';
import api from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { errorMessage, useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { preloadLivenessEngine, useEyeBlinkLiveness } from './attendance/liveness';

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Variance of the Laplacian kernel over a downsampled grayscale frame — higher = sharper. */
function laplacianVariance(image: ImageData): number {
  const { width, height, data } = image;
  const gray = new Float32Array(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    gray[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const step = 3;
  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      const i = y * width + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/**
 * Capture the sharpest of 3 consecutive frames at the camera's native
 * resolution so motion blur from a blink/head movement is never saved.
 */
async function captureSharpestFrame(video: HTMLVideoElement): Promise<Blob> {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error('The camera is still starting. Please try again in a moment.');
  }
  const width = video.videoWidth;
  const height = video.videoHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Could not prepare the camera image.');
  }
  const samples: ImageData[] = [];
  for (let i = 0; i < 3; i += 1) {
    context.drawImage(video, 0, 0, width, height);
    samples.push(context.getImageData(0, 0, width, height));
    if (i < 2) await sleep(150);
  }
  let best = 0;
  let bestScore = -Infinity;
  samples.forEach((sample, index) => {
    const score = laplacianVariance(sample);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  // Mirror horizontally so the saved photo matches the selfie-style preview.
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const tmpContext = tmp.getContext('2d');
  if (!tmpContext) {
    throw new Error('Could not prepare the camera image.');
  }
  tmpContext.putImageData(samples[best], 0, 0);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const outContext = out.getContext('2d');
  if (!outContext) {
    throw new Error('Could not prepare the camera image.');
  }
  outContext.translate(width, 0);
  outContext.scale(-1, 1);
  outContext.drawImage(tmp, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    out.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not capture the verification photo.'))),
      'image/jpeg',
      0.88,
    );
  });
}

/** Single live frame at native resolution — the hard-timeout fallback. */
function captureSingleFrame(video: HTMLVideoElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      reject(new Error('The camera is still starting. Please try again in a moment.'));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('Could not prepare the camera image.'));
      return;
    }
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not capture the verification photo.'))),
      'image/jpeg',
      0.85,
    );
  });
}

/** Multi-frame sharp pick with a hard timeout — never hangs on "Hold still". */
async function captureBestFrame(video: HTMLVideoElement, timeoutMs = 800): Promise<Blob> {
  return Promise.race([
    captureSharpestFrame(video),
    sleep(timeoutMs).then(() => captureSingleFrame(video)),
  ]);
}

/**
 * Downscale + recompress the verification photo before upload — max 720px
 * wide JPEG at q0.75 keeps payloads ~50–150KB so Nginx/Express never reject
 * them with 413 Payload Too Large. Falls back to the original blob on failure.
 */
async function compressPhotoForUpload(blob: Blob, maxWidth = 720, quality = 0.75): Promise<Blob> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      const srcWidth = bitmap.width;
      const srcHeight = bitmap.height;
      const scale = Math.min(1, maxWidth / srcWidth);
      if (scale >= 1 && blob.size <= 400 * 1024) {
        bitmap.close();
        return blob;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcWidth * scale));
      canvas.height = Math.max(1, Math.round(srcHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) { bitmap.close(); return blob; }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return await new Promise<Blob>((resolve) => {
        canvas.toBlob((out) => resolve(out ?? blob), 'image/jpeg', quality);
      });
    }
    // Fallback for browsers without createImageBitmap
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('decode'));
        img.src = url;
      });
      const srcWidth = img.naturalWidth;
      const srcHeight = img.naturalHeight;
      const scale = Math.min(1, maxWidth / srcWidth);
      if (scale >= 1 && blob.size <= 400 * 1024) return blob;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcWidth * scale));
      canvas.height = Math.max(1, Math.round(srcHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob>((resolve) => {
        canvas.toBlob((out) => resolve(out ?? blob), 'image/jpeg', quality);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return blob;
  }
}

const bufferToBase64url = (buffer: ArrayBuffer | Uint8Array) => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const base64urlToBytes = (value: string) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

/** Convert server-generated WebAuthn JSON options into credential request/create inputs. */
function publicKeyOptions(options: any, mode: 'create' | 'get') {
  const base = { ...options, challenge: base64urlToBytes(options.challenge) };
  if (mode === 'create') {
    return {
      ...base,
      user: { ...options.user, id: base64urlToBytes(options.user.id) },
      excludeCredentials: (options.excludeCredentials ?? []).map((credential: any) => ({
        ...credential,
        id: base64urlToBytes(credential.id),
      })),
    };
  }
  return {
    ...base,
    allowCredentials: (options.allowCredentials ?? []).map((credential: any) => ({
      ...credential,
      id: base64urlToBytes(credential.id),
    })),
  };
}

function credentialToJSON(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const transports = typeof (response as AuthenticatorAttestationResponse).getTransports === 'function'
    ? (response as AuthenticatorAttestationResponse).getTransports()
    : [];
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      attestationObject: 'attestationObject' in response ? bufferToBase64url((response as AuthenticatorAttestationResponse).attestationObject) : undefined,
      authenticatorData: 'authenticatorData' in response ? bufferToBase64url((response as AuthenticatorAssertionResponse).authenticatorData) : undefined,
      signature: 'signature' in response ? bufferToBase64url((response as AuthenticatorAssertionResponse).signature) : undefined,
      userHandle: 'userHandle' in response && (response as AuthenticatorAssertionResponse).userHandle
        ? bufferToBase64url((response as AuthenticatorAssertionResponse).userHandle as ArrayBuffer)
        : null,
      transports,
    },
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
  };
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedBlobRef = useRef<Blob | null>(null);
  const mountedRef = useRef(true);
  const [cameraError, setCameraError] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState('');
  const [phase, setPhase] = useState<'scanning' | 'holding' | 'preview'>('scanning');
  const [manualCaptureReady, setManualCaptureReady] = useState(false);
  const [method, setMethod] = useState<'camera' | 'biometric'>('camera');
  const [bioSupported, setBioSupported] = useState(false);
  const [bioStatus, setBioStatus] = useState<{ registered: boolean; count: number } | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState('');
  const isCheckIn = action === 'check-in';
  const liveness = useEyeBlinkLiveness(videoRef, isCheckIn && method === 'camera' && ready && phase === 'scanning' && !capturedUrl);
  const livenessRetryRef = useRef(liveness.retry);
  livenessRetryRef.current = liveness.retry;
  const captureInFlightRef = useRef(false);
  const holdTimerRef = useRef<number | undefined>(undefined);
  const manualTimerRef = useRef<number | undefined>(undefined);

  // Warm the liveness model as soon as the modal mounts so scanning starts fast.
  useEffect(() => {
    preloadLivenessEngine();
  }, []);

  // WebAuthn availability + registration state (check-in only).
  useEffect(() => {
    if (!isCheckIn) return;
    const supported = typeof window !== 'undefined'
      && 'PublicKeyCredential' in window
      && !!navigator.credentials?.create
      && !!navigator.credentials?.get;
    setBioSupported(supported);
    if (!supported) return;
    api.get('/attendance/webauthn/status')
      .then((response) => setBioStatus(response.data))
      .catch(() => setBioStatus({ registered: false, count: 0 }));
  }, [isCheckIn]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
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
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
        if (mountedRef.current) setReady(true);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      const name = (error as DOMException)?.name;
      setCameraError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
        : name === 'NotFoundError'
          ? 'No camera was found on this device.'
          : 'Could not open the camera. Check that it is not being used by another app.');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void startCamera();
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const finishCapture = useCallback((blob: Blob) => {
    capturedBlobRef.current = blob;
    setCapturedUrl(URL.createObjectURL(blob));
    setPhase('preview');
    stopCamera();
  }, [stopCamera]);

  // Hard-capped capture: waits briefly for a decodable frame, then grabs the
  // sharpest of 3 native-res frames with an 800ms fallback to a single frame.
  const runCapture = useCallback(async () => {
    const video = videoRef.current;
    try {
      for (let i = 0; i < 6 && (!video || video.readyState < 2 || !video.videoWidth); i += 1) {
        await sleep(50);
      }
      if (!video || video.readyState < 2 || !video.videoWidth) {
        throw new Error('The camera is still starting. Please try again in a moment.');
      }
      const blob = await captureBestFrame(video, 700);
      if (!mountedRef.current) return;
      finishCapture(blob);
    } catch {
      if (!mountedRef.current) return;
      captureInFlightRef.current = false;
      setCameraError('Could not capture the verification photo. Please try again.');
      setPhase('scanning');
      livenessRetryRef.current();
    }
  }, [finishCapture]);

  // Blink passed → short settle, then capture exactly once. The hold timer lives
  // in a ref (never in effect cleanup) so the phase change cannot cancel it —
  // this is what previously froze the modal on "Hold still… capturing".
  useEffect(() => {
    if (!liveness.passed || capturedBlobRef.current || captureInFlightRef.current) return;
    captureInFlightRef.current = true;
    setPhase('holding');
    holdTimerRef.current = window.setTimeout(() => {
      void runCapture();
    }, 300);
  }, [liveness.passed, runCapture]);

  // After 5s without a successful scan, offer a manual capture escape hatch.
  useEffect(() => {
    if (!isCheckIn || method !== 'camera' || capturedUrl || !ready || phase !== 'scanning') {
      setManualCaptureReady(false);
      return;
    }
    manualTimerRef.current = window.setTimeout(() => setManualCaptureReady(true), 5000);
    return () => {
      if (manualTimerRef.current !== undefined) window.clearTimeout(manualTimerRef.current);
    };
  }, [isCheckIn, method, capturedUrl, ready, phase]);

  // Clear pending timers on unmount.
  useEffect(() => () => {
    if (holdTimerRef.current !== undefined) window.clearTimeout(holdTimerRef.current);
    if (manualTimerRef.current !== undefined) window.clearTimeout(manualTimerRef.current);
  }, []);

  const manualCapture = () => {
    if (captureInFlightRef.current || !videoRef.current) return;
    captureInFlightRef.current = true;
    setManualCaptureReady(false);
    setCameraError('');
    setPhase('holding');
    holdTimerRef.current = window.setTimeout(() => {
      void runCapture();
    }, 300);
  };

  const retake = () => {
    capturedBlobRef.current = null;
    captureInFlightRef.current = false;
    setCapturedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setPhase('scanning');
    setReady(false);
    setCameraError('');
    setManualCaptureReady(false);
    stopCamera();
    liveness.retry();
    void startCamera();
  };

  const registerBiometric = async () => {
    setBioBusy(true);
    setBioError('');
    try {
      const optionsResponse = await api.post('/attendance/webauthn/register/options');
      const credential = await navigator.credentials.create({
        publicKey: publicKeyOptions(optionsResponse.data, 'create') as PublicKeyCredentialCreationOptions,
      });
      if (!credential) throw new Error('Registration was cancelled.');
      await api.post('/attendance/webauthn/register', {
        response: credentialToJSON(credential as PublicKeyCredential),
        deviceName: 'This device',
      });
      setBioStatus({ registered: true, count: (bioStatus?.count ?? 0) + 1 });
    } catch (error) {
      const name = (error as DOMException)?.name;
      setBioError(name === 'NotAllowedError'
        ? 'Fingerprint registration was cancelled.'
        : errorMessage(error, 'Could not register your fingerprint. Please try again.'));
    } finally {
      setBioBusy(false);
    }
  };

  const punchWithBiometric = async () => {
    setBioBusy(true);
    setBioError('');
    try {
      const optionsResponse = await api.post('/attendance/webauthn/auth/options');
      const assertion = await navigator.credentials.get({
        publicKey: publicKeyOptions(optionsResponse.data, 'get') as PublicKeyCredentialRequestOptions,
      });
      if (!assertion) throw new Error('Verification was cancelled.');
      const response = await api.post('/attendance/webauthn/check-in', {
        response: credentialToJSON(assertion as PublicKeyCredential),
      });
      stopCamera();
      if (response.data?.notice) toast.info('Attendance synced', response.data.message);
      onComplete(response.data);
    } catch (error) {
      const name = (error as DOMException)?.name;
      setBioError(name === 'NotAllowedError'
        ? 'Fingerprint verification was cancelled — try again or switch to the camera option.'
        : errorMessage(error, 'Fingerprint verification failed. You can switch to the camera option.'));
    } finally {
      setBioBusy(false);
    }
  };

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
        if (!video) {
          setCameraError('The camera is still starting. Please try again in a moment.');
          return;
        }
        photo = await captureBestFrame(video, 900);
      }
      // Compress before upload — keeps the multipart payload small enough that
      // Nginx/Express never reject it with 413 Payload Too Large.
      photo = await compressPhotoForUpload(photo);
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
      const status = (error as { response?: { status?: number } })?.response?.status;
      const message = status === 413
        ? 'The photo was too large for the server. It has been compressed automatically — please try again.'
        : errorMessage(error, 'Could not save your attendance.');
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

  const punchReady = isCheckIn ? phase === 'preview' : ready && phase === 'scanning';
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
          {isCheckIn && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-zinc-800/70">
              {([
                { id: 'camera' as const, label: 'Camera (Eye Blink)', Icon: Camera },
                { id: 'biometric' as const, label: 'Fingerprint / Biometric', Icon: Fingerprint },
              ]).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setMethod(id);
                    if (id === 'biometric') {
                      stopCamera();
                      setReady(false);
                    } else if (!streamRef.current) {
                      setReady(false);
                      void startCamera();
                    }
                  }}
                  disabled={id === 'biometric' && !bioSupported}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition',
                    method === id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                      : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200',
                    id === 'biometric' && !bioSupported && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />{label}
                </button>
              ))}
            </div>
          )}
          {isCheckIn && method === 'biometric' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-5 text-center dark:border-zinc-800 dark:bg-zinc-900/50">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <Fingerprint className="h-7 w-7" />
              </span>
              <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-zinc-100">Punch in with your fingerprint</h3>
              <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-zinc-400">
                Use your phone or computer&apos;s built-in fingerprint / Face ID to verify and punch in instantly.
              </p>
              {bioStatus === null ? (
                <p className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Checking device…</p>
              ) : !bioStatus.registered ? (
                <div className="mt-4 space-y-2">
                  <Button type="button" onClick={registerBiometric} disabled={bioBusy || !bioSupported} className="gradient-brand-btn text-white">
                    {bioBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
                    {bioBusy ? 'Waiting for fingerprint…' : 'Register Fingerprint / Device'}
                  </Button>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500">One-time setup — your fingerprint stays on this device.</p>
                </div>
              ) : (
                <div className="mt-4 space-y-2">
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30">
                    <Check className="h-3 w-3" />✓ Fingerprint registered{bioStatus.count > 1 ? ` (${bioStatus.count} devices)` : ''}
                  </p>
                  <div>
                    <Button type="button" onClick={punchWithBiometric} disabled={bioBusy || !bioSupported} className="gradient-brand-btn text-white">
                      {bioBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
                      {bioBusy ? 'Verify with fingerprint…' : 'Punch with Fingerprint'}
                    </Button>
                  </div>
                </div>
              )}
              {bioError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-400">{bioError}</p>}
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={close}>Cancel</Button>
              </div>
            </div>
          ) : (
          <>
          <div className={cn('relative overflow-hidden rounded-xl bg-slate-950', isCheckIn ? 'aspect-video border border-slate-800' : 'aspect-[4/3]')}>
            <video ref={videoRef} className={cn('-scale-x-100 h-full w-full object-cover', capturedUrl && 'opacity-0')} autoPlay muted playsInline />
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

            {isCheckIn && ready && phase === 'scanning' && !capturedUrl && (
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

            {isCheckIn && phase === 'holding' && !capturedUrl && (
              <>
                {/* Green steady frame while the sharp capture settles */}
                <div className="pointer-events-none absolute inset-0 rounded-xl border-2 border-emerald-400" style={{ boxShadow: '0 0 0 9999px rgba(6,78,59,0.25), 0 0 18px 2px rgba(16,185,129,0.5)' }} />
                {(['left-5 top-5 border-l-4 border-t-4 rounded-tl-xl', 'right-5 top-5 border-r-4 border-t-4 rounded-tr-xl', 'left-5 bottom-5 border-l-4 border-b-4 rounded-bl-xl', 'right-5 bottom-5 border-r-4 border-b-4 rounded-br-xl'] as const).map((cls) => (
                  <span key={cls} className={cn('pointer-events-none absolute h-9 w-9 border-emerald-300', cls)} />
                ))}
                <span className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-500/90 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-sm">
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Hold still… capturing
                </span>
              </>
            )}

            {isCheckIn && capturedUrl && (
              <span className="absolute left-1/2 top-3 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-emerald-500/90 px-3 py-1 text-[11px] font-bold text-white shadow-lg">
                <Check className="h-3.5 w-3.5" />✓ Photo Captured — Liveness Verified
              </span>
            )}

            {!isCheckIn && ready && <span className="absolute bottom-3 left-3 rounded-full bg-black/50 px-2.5 py-1 text-xs text-white">Live camera</span>}
          </div>

          {isCheckIn && !capturedUrl && (
            <div className={cn(
              'flex items-center gap-2 rounded-lg px-3 py-2 text-sm',
              phase === 'holding' || liveness.status === 'passed'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                : liveness.status === 'error'
                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                  : 'bg-cyan-50 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300',
            )}>
              {phase === 'holding'
                ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" />
                : liveness.status === 'loading' || liveness.status === 'scanning'
                  ? <ScanFace className="h-4 w-4 shrink-0 animate-pulse" />
                  : liveness.status === 'passed'
                    ? <Check className="h-4 w-4 shrink-0" />
                    : <X className="h-4 w-4 shrink-0" />}
              <span className="flex-1">
                {phase === 'holding' ? 'Blink passed! Hold still… capturing your photo' : liveness.message}
              </span>
              {liveness.status === 'error' && (
                <Button type="button" variant="outline" size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={liveness.retry}>
                  Retry
                </Button>
              )}
            </div>
          )}

          {cameraError && <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-400">{cameraError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {isCheckIn && manualCaptureReady && phase === 'scanning' && !capturedUrl && (
              <Button type="button" variant="outline" onClick={manualCapture} className="border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-500/40 dark:text-amber-300">
                <Camera className="h-4 w-4" />Capture Manually
              </Button>
            )}
            {isCheckIn && capturedUrl && (
              <Button type="button" variant="outline" onClick={retake} disabled={saving}>
                Retake
              </Button>
            )}
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button
              type="button"
              onClick={capture}
              disabled={!punchReady || saving || (isCheckIn && (liveness.status === 'error' || phase === 'holding'))}
              className="gradient-brand-btn text-white"
            >
              {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <><Camera className="h-4 w-4" /><Check className="h-4 w-4" /></>}
              {saving ? 'Saving…' : isCheckIn ? (capturedUrl ? 'Confirm & Punch' : 'Complete Blink Check to Punch') : 'Capture and punch'}
            </Button>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}
