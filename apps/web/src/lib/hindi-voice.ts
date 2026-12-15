'use client';

/**
 * Gender-aware Hindi voice alerts (zero-cost, client-side speechSynthesis).
 *
 * Salutation is derived from the recipient's saved `gender`:
 *   FEMALE → "Behen"   (Male / unset → "Bhai")
 *
 * Respects the in-app sound toggles (`looply_notify_muted`,
 * `looply_sound_enabled`) and dedupes by event id in sessionStorage so a
 * refresh never replays old alerts.
 */

export type HindiEvent = 'task_assigned' | 'task_submitted' | 'task_completed';

const LINES: Record<HindiEvent, { male: string; female: string }> = {
  task_assigned: {
    male: 'Bhai, ek aur task mila hai, isko jaldi complete karna hai!',
    female: 'Behen, ek aur task mila hai, isko jaldi complete karna hai!',
  },
  task_submitted: {
    male: 'Bhai, task toh approval ke liye gaya, ab wait karte hain!',
    female: 'Behen, task toh approval ke liye gaya, ab wait karte hain!',
  },
  task_completed: {
    male: 'Oye hoye bhai, kamaal kar diya! Task complete ho gaya, ab thoda chill maaro!',
    female: 'Oye hoye behen, kamaal kar diya! Task complete ho gaya, ab thoda chill maaro!',
  },
};

const SPOKEN_KEY = 'looply_voice_spoken';
const MAX_SPOKEN = 200;

function soundAllowed(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    if (localStorage.getItem('looply_notify_muted') === '1') return false;
    if (localStorage.getItem('looply_sound_enabled') === '0') return false;
  } catch { /* storage unavailable — allow */ }
  return true;
}

function alreadySpoken(id: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`${SPOKEN_KEY}:${id}`) === '1';
  } catch { return false; }
}

function markSpoken(id: string) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(`${SPOKEN_KEY}:${id}`, '1');
    // Keep the map bounded — drop oldest keys beyond MAX_SPOKEN entries.
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(`${SPOKEN_KEY}:`)) keys.push(k);
    }
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SPOKEN))) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}

let cachedVoice: SpeechSynthesisVoice | null | undefined;

function pickHindiVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined) return cachedVoice;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return (cachedVoice = null);
  const voices = window.speechSynthesis.getVoices();
  cachedVoice =
    voices.find((v) => /hi[-_]in/i.test(v.lang)) ??
    voices.find((v) => /hindi|हिन्दी|हिंदी/i.test(v.name)) ??
    null;
  return cachedVoice;
}

/** Warm the voice list + speech engine on first user gesture (Chrome/Safari requirement). */
export function unlockHindiVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.getVoices();
    const u = new SpeechSynthesisUtterance('');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

export interface SpeakOptions {
  /** Stable dedupe id — same id never speaks twice within the tab session. */
  id?: string;
  /** Recipient gender ('FEMALE' → Behen, otherwise Bhai). */
  gender?: string | null;
  /** Bypass the sound-enabled check (settings preview). */
  force?: boolean;
}

/** Speak a Hindi task-event alert. Returns true when speech was triggered. */
export function speakHindiAlert(event: HindiEvent, opts: SpeakOptions = {}): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  if (!opts.force && !soundAllowed()) return false;
  const id = opts.id ?? `${event}:${Date.now()}`;
  if (alreadySpoken(id)) return false;
  markSpoken(id);

  const text = LINES[event][String(opts.gender ?? '').toUpperCase() === 'FEMALE' ? 'female' : 'male'];
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'hi-IN';
  utterance.rate = 1.02;
  utterance.pitch = 1.05;
  const voice = pickHindiVoice();
  if (voice) utterance.voice = voice;

  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** Settings "Test Voice" preview — always speaks regardless of toggles. */
export function previewHindiVoice(gender?: string | null): boolean {
  return speakHindiAlert('task_assigned', { id: `preview:${Date.now()}`, gender, force: true });
}
