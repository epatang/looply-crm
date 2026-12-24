'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

export type BlinkLivenessStatus = 'loading' | 'scanning' | 'passed' | 'error';

// MediaPipe FaceLandmarker canonical eye landmark indices (iris-free mesh).
const LEFT_EYE = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];

const OPEN_THRESHOLD = 0.22;
const CLOSED_THRESHOLD = 0.16;
const CLOSED_FRAMES_REQUIRED = 2;
const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type Landmark = { x: number; y: number; z?: number };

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
 * A blink = EAR below 0.16 for >=2 consecutive frames, then back above 0.22.
 * Runs only while `enabled` (camera stream live); cleans up on unmount.
 */
export function useEyeBlinkLiveness(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
) {
  const [status, setStatus] = useState<BlinkLivenessStatus>('loading');
  const [message, setMessage] = useState('Loading liveness engine…');
  const passedRef = useRef(false);
  const closedStreak = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    type LandmarkerLike = {
      detectForVideo: (v: HTMLVideoElement, t: number) => { faceLandmarks?: Landmark[][] };
      close: () => void;
    };
    let landmarker: LandmarkerLike | null = null;

    const fail = () => {
      if (cancelled) return;
      setStatus('error');
      setMessage('Could not load the liveness engine. Check your connection and retry.');
    };

    void (async () => {
      try {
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
        if (cancelled) {
          detector.close();
          return;
        }
        landmarker = detector as unknown as LandmarkerLike;
        setStatus('scanning');
        setMessage('Status: Detecting face… Please blink your eyes now');

        timer = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || !video.videoWidth || passedRef.current) return;
          try {
            const result = detector.detectForVideo(video, performance.now());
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
                setMessage('Blink detected… please open your eyes');
              }
              return;
            }
            if (ear > OPEN_THRESHOLD) {
              if (closedStreak.current >= CLOSED_FRAMES_REQUIRED) {
                passedRef.current = true;
                setStatus('passed');
                setMessage('✓ Eye Blink Detected! (1/1 Blink Passed)');
                if (timer !== undefined) window.clearInterval(timer);
                return;
              }
              closedStreak.current = 0;
            }
            setMessage('Status: Detecting face… Please blink your eyes now');
          } catch {
            // Skip undecodable frames; the next tick retries.
          }
        }, 120);
      } catch {
        fail();
      }
    })();

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
      landmarker?.close();
    };
  }, [enabled, videoRef]);

  return { status, message, passed: status === 'passed' };
}
