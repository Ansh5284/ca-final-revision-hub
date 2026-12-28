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

export interface WallClockTimerState {
  remainingAnchorMs: number;
  elapsedAnchorMs: number;
  startedAtMs: number | null;
}

export interface WallClockTimerReading {
  remainingSeconds: number;
  elapsedSeconds: number;
  remainingMs: number;
  elapsedMs: number;
  expired: boolean;
}

/**
 * Creates a wall-clock anchored timer state that tracks real elapsed/remaining time
 * across browser throttling, background tabs, screensavers, and system sleep.
 */
export function createWallClockTimer(
  initialSeconds: number,
  options?: { running?: boolean; nowMs?: number; initialElapsedSeconds?: number },
): WallClockTimerState {
  const safeInitialMs = Math.max(0, Math.round(initialSeconds * 1000));
  const safeElapsedMs = Math.max(0, Math.round((options?.initialElapsedSeconds ?? 0) * 1000));
  const running = options?.running ?? true;
  const nowMs = options?.nowMs ?? Date.now();
  return {
    remainingAnchorMs: safeInitialMs,
    elapsedAnchorMs: safeElapsedMs,
    startedAtMs: running ? nowMs : null,
  };
}

/**
 * Computes current countdown remaining seconds and elapsed seconds from wall-clock time.
 */
export function readWallClockTimer(
  state: WallClockTimerState,
  nowMs: number = Date.now(),
): WallClockTimerReading {
  const deltaMs = state.startedAtMs === null ? 0 : Math.max(0, nowMs - state.startedAtMs);
  const remainingMs = Math.max(0, state.remainingAnchorMs - deltaMs);
  const elapsedMs = state.elapsedAnchorMs + deltaMs;
  return {
    remainingSeconds: Math.ceil(remainingMs / 1000),
    elapsedSeconds: Math.floor(elapsedMs / 1000),
    remainingMs,
    elapsedMs,
    expired: remainingMs <= 0,
  };
}

/**
 * Freezes the timer at the current wall-clock timestamp while preserving sub-second precision.
 */
export function pauseWallClockTimer(
  state: WallClockTimerState,
  nowMs: number = Date.now(),
): WallClockTimerState {
  if (state.startedAtMs === null) return state;
  const reading = readWallClockTimer(state, nowMs);
  return {
    remainingAnchorMs: reading.remainingMs,
    elapsedAnchorMs: reading.elapsedMs,
    startedAtMs: null,
  };
}

/**
 * Resumes a paused timer from the current wall-clock timestamp without counting paused duration.
 */
export function resumeWallClockTimer(
  state: WallClockTimerState,
  nowMs: number = Date.now(),
): WallClockTimerState {
  if (state.startedAtMs !== null) return state;
  return {
    ...state,
    startedAtMs: nowMs,
  };
}

/**
 * Resets the countdown portion while optionally preserving elapsed time (e.g. changing quiz preset).
 */
export function resetWallClockCountdown(
  state: WallClockTimerState,
  nextSeconds: number,
  options?: { running?: boolean; preserveElapsed?: boolean; nowMs?: number },
): WallClockTimerState {
  const nowMs = options?.nowMs ?? Date.now();
  const reading = readWallClockTimer(state, nowMs);
  const running = options?.running ?? state.startedAtMs !== null;
  return {
    remainingAnchorMs: Math.max(0, Math.round(nextSeconds * 1000)),
    elapsedAnchorMs: options?.preserveElapsed ? reading.elapsedMs : 0,
    startedAtMs: running ? nowMs : null,
  };
}

