'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type BlinkLivenessStatus = 'loading' | 'scanning' | 'passed' | 'error';

// MediaPipe FaceLandmarker canonical eye landmark indices (iris-free mesh).
const LEFT_EYE = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];

const OPEN_THRESHOLD = 0.21;
const CLOSED_THRESHOLD = 0.18;
const CLOSED_FRAMES_REQUIRED = 2;
const DETECT_INTERVAL_MS = 66; // ~15fps — fast enough for a natural blink
const SCAN_TIMEOUT_MS = 12_000;
const DETECT_WIDTH = 320; // lightweight inference resolution; video stays high-res
const DETECT_HEIGHT = 240;
const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type Landmark = { x: number; y: number; z?: number };
type DetectSource = HTMLVideoElement | HTMLCanvasElement;
type LandmarkerLike = {
  detectForVideo: (source: DetectSource, timestamp: number) => { faceLandmarks?: Landmark[][] };
  close: () => void;
};

// Shared, cached landmarker: the WASM + .task model download once per session,
// so reopening the modal is instant and concurrent mounts reuse the instance.
let landmarkerPromise: Promise<LandmarkerLike> | null = null;

function getLandmarker(): Promise<LandmarkerLike> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
      const detector = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        minFaceDetectionConfidence: 0.4,
        minFacePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
      return detector as unknown as LandmarkerLike;
    })();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

/** Warm the shared landmarker/model as soon as the modal mounts. */
export function preloadLivenessEngine() {
  void getLandmarker().catch(() => {});
}

function distance(a: Landmark, b: Landmark) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Eye Aspect Ratio: (p2-p6 + p3-p5) / (2 * p1-p4) on normalized landmarks. */
function eyeAspectRatio(landmarks: Landmark[], indices: number[]) {
  const [p1, p2, p3, p4, p5, p6] = indices.map((i) => landmarks[i]);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0;
  return (distance(p2, p6) + distance(p3, p5)) / (2 * distance(p1, p4));
}

/**
 * Real-time eye-blink liveness check powered by MediaPipe FaceLandmarker.
 * A blink = EAR dips below 0.18 for >=2 consecutive frames, then back above 0.21.
 * Runs only while `enabled` (camera stream live); cleans up on unmount.
 * The shared detector is intentionally NOT closed on cleanup so it can be reused.
 */
export function useEyeBlinkLiveness(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
) {
  const [status, setStatus] = useState<BlinkLivenessStatus>('loading');
  const [message, setMessage] = useState('Loading liveness engine…');
  const [attempt, setAttempt] = useState(0);
  const passedRef = useRef(false);
  const closedStreak = useRef(0);

  const retry = useCallback(() => {
    passedRef.current = false;
    closedStreak.current = 0;
    setStatus('loading');
    setMessage('Loading liveness engine…');
    setAttempt((a) => a + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    let timeout: number | undefined;
    let detectCanvas: HTMLCanvasElement | null = null;
    let detectCtx: CanvasRenderingContext2D | null = null;
    let canvasFailed = false;
    passedRef.current = false;
    closedStreak.current = 0;

    const fail = (detail?: string) => {
      if (cancelled || passedRef.current) return;
      setStatus('error');
      setMessage(detail ?? 'Could not load the liveness engine. Check your connection and retry.');
    };

    void (async () => {
      try {
        const detector = await getLandmarker();
        if (cancelled) return;
        setStatus('scanning');
        setMessage('Scanning… please blink your eyes');

        timeout = window.setTimeout(() => {
          if (cancelled || passedRef.current) return;
          setStatus('error');
          setMessage('Scan timed out — move to better light or look directly at the camera, then tap Retry.');
        }, SCAN_TIMEOUT_MS);

        timer = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || !video.videoWidth || passedRef.current) return;
          try {
            // Downscale to 320x240 for detection only; the video element stays
            // high-resolution for the actual photo capture.
            let source: DetectSource = video;
            if (!canvasFailed) {
              if (!detectCanvas) {
                detectCanvas = document.createElement('canvas');
                detectCanvas.width = DETECT_WIDTH;
                detectCanvas.height = DETECT_HEIGHT;
                detectCtx = detectCanvas.getContext('2d');
              }
              if (detectCtx) {
                try {
                  detectCtx.drawImage(video, 0, 0, DETECT_WIDTH, DETECT_HEIGHT);
                  source = detectCanvas;
                } catch {
                  canvasFailed = true;
                  source = video;
                }
              }
            }
            let result: { faceLandmarks?: Landmark[][] };
            try {
              result = detector.detectForVideo(source, performance.now());
            } catch {
              if (source !== detectCanvas) return;
              canvasFailed = true;
              result = detector.detectForVideo(video, performance.now());
            }
            const landmarks = result.faceLandmarks?.[0];
            if (!landmarks || landmarks.length < 468) {
              closedStreak.current = 0;
              setMessage('No face detected — please look directly into the camera');
              return;
            }
            const ear = (eyeAspectRatio(landmarks, LEFT_EYE) + eyeAspectRatio(landmarks, RIGHT_EYE)) / 2;
            if (ear < CLOSED_THRESHOLD) {
              closedStreak.current += 1;
              if (closedStreak.current >= CLOSED_FRAMES_REQUIRED) {
                setMessage('Blink detected! Hold still…');
              }
              return;
            }
            if (ear > OPEN_THRESHOLD) {
              if (closedStreak.current >= CLOSED_FRAMES_REQUIRED) {
                passedRef.current = true;
                setStatus('passed');
                setMessage('✓ Blink detected — hold still, capturing your photo…');
                if (timer !== undefined) window.clearInterval(timer);
                if (timeout !== undefined) window.clearTimeout(timeout);
                return;
              }
              closedStreak.current = 0;
            }
            setMessage('Scanning… please blink your eyes');
          } catch {
            // Skip undecodable frames; the next tick retries.
          }
        }, DETECT_INTERVAL_MS);
      } catch {
        fail();
      }
    })();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
      if (timeout !== undefined) window.clearTimeout(timeout);
      // NOTE: the shared landmarker is cached module-wide and intentionally not
      // closed here so reopening the modal reuses the warm model instance.
    };
  }, [enabled, videoRef, attempt]);

  return { status, message, passed: status === 'passed', retry };
}
