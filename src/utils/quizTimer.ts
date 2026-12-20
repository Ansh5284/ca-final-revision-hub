export type TimerUrgency = 'idle' | 'normal' | 'warning' | 'critical' | 'expired';

export const TIMER_LIMITS = {
  minCustomMinutes: 1,
  maxCustomMinutes: 240,
  defaultSecondsPerQuestion: 120,
} as const;

/**
 * Default quiz timer: 2 minutes per question (minimum 2 minutes).
 */
export function getDefaultTimerSeconds(questionCount: number): number {
  const safeCount = Number.isFinite(questionCount) ? Math.max(1, Math.floor(questionCount)) : 1;
  return safeCount * TIMER_LIMITS.defaultSecondsPerQuestion;
}

/**
 * Validates and converts a user-entered custom duration (in minutes) into seconds.
 */
export function parseCustomMinutesToSeconds(rawMinutes: string | number): {
  valid: boolean;
  seconds?: number;
  minutes?: number;
  error?: string;
} {
  const numeric = typeof rawMinutes === 'number' ? rawMinutes : Number(String(rawMinutes).trim());
  if (!Number.isFinite(numeric) || !Number.isInteger(numeric)) {
    return { valid: false, error: 'Enter a whole number of minutes.' };
  }
  if (numeric < TIMER_LIMITS.minCustomMinutes || numeric > TIMER_LIMITS.maxCustomMinutes) {
    return {
      valid: false,
      error: `Custom timer must be between ${TIMER_LIMITS.minCustomMinutes} and ${TIMER_LIMITS.maxCustomMinutes} minutes.`,
    };
  }
  return { valid: true, minutes: numeric, seconds: numeric * 60 };
}

/**
 * Formats remaining seconds as MM:SS (or H:MM:SS when >= 60 minutes) for crisp tabular display.
 */
export function formatTimerClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats elapsed time cleanly for completed evaluation summary (e.g. "24m 18s" or "42s").
 */
export function formatElapsedDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

/**
 * Computes remaining ratio (0..1) for the smooth depleting time progress bar.
 */
export function getRemainingRatio(remainingSeconds: number, totalSeconds: number): number {
  if (totalSeconds <= 0) return 0;
  return Math.max(0, Math.min(1, remainingSeconds / totalSeconds));
}

/**
 * Calm, progressive urgency stages so the student feels time slipping away without noisy distraction.
 */
export function getTimerUrgency(params: {
  enabled: boolean;
  remainingSeconds: number;
  totalSeconds: number;
}): TimerUrgency {
  if (!params.enabled || params.totalSeconds <= 0) return 'idle';
  if (params.remainingSeconds <= 0) return 'expired';

  const ratio = getRemainingRatio(params.remainingSeconds, params.totalSeconds);
  if (ratio <= 0.1 || params.remainingSeconds <= 60) {
    return 'critical';
  }
  if (ratio <= 0.25 || params.remainingSeconds <= 180) {
    return 'warning';
  }
  return 'normal';
}

export function getTimerUrgencyLabel(urgency: TimerUrgency, isPaused: boolean): string {
  if (urgency === 'idle') return 'Untimed';
  if (urgency === 'expired') return "Time's up";
  if (isPaused) return 'Paused';
  if (urgency === 'critical') return 'Final stretch';
  if (urgency === 'warning') return 'Running low';
  return 'On pace';
}
