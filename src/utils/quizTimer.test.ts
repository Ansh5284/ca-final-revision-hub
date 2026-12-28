import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWallClockTimer,
  formatElapsedDuration,
  formatTimerClock,
  getDefaultTimerSeconds,
  getRemainingRatio,
  getTimerUrgency,
  getTimerUrgencyLabel,
  parseCustomMinutesToSeconds,
  pauseWallClockTimer,
  readWallClockTimer,
  resetWallClockCountdown,
  resumeWallClockTimer,
} from './quizTimer';

test('getDefaultTimerSeconds allocates 2 minutes per question with safe lower bound', () => {
  assert.equal(getDefaultTimerSeconds(40), 4800);
  assert.equal(getDefaultTimerSeconds(15), 1800);
  assert.equal(getDefaultTimerSeconds(0), 120);
  assert.equal(getDefaultTimerSeconds(-5), 120);
});

test('parseCustomMinutesToSeconds validates integer bounds cleanly', () => {
  assert.deepEqual(parseCustomMinutesToSeconds('45'), {
    valid: true,
    minutes: 45,
    seconds: 2700,
  });
  assert.equal(parseCustomMinutesToSeconds('0').valid, false);
  assert.equal(parseCustomMinutesToSeconds('300').valid, false);
  assert.equal(parseCustomMinutesToSeconds('12.5').valid, false);
  assert.equal(parseCustomMinutesToSeconds('abc').valid, false);
});

test('formatTimerClock and formatElapsedDuration format MM:SS and H:MM:SS cleanly', () => {
  assert.equal(formatTimerClock(2400), '40:00');
  assert.equal(formatTimerClock(65), '01:05');
  assert.equal(formatTimerClock(3661), '1:01:01');
  assert.equal(formatTimerClock(-10), '00:00');

  assert.equal(formatElapsedDuration(45), '45s');
  assert.equal(formatElapsedDuration(125), '2m 5s');
  assert.equal(formatElapsedDuration(3725), '1h 2m 5s');
});

test('getTimerUrgency transitions smoothly from normal -> warning -> critical -> expired', () => {
  assert.equal(
    getTimerUrgency({ enabled: true, remainingSeconds: 1800, totalSeconds: 2400 }),
    'normal',
  );
  assert.equal(
    getTimerUrgency({ enabled: true, remainingSeconds: 500, totalSeconds: 2400 }),
    'warning',
  );
  assert.equal(
    getTimerUrgency({ enabled: true, remainingSeconds: 180, totalSeconds: 2400 }),
    'critical',
  );
  assert.equal(
    getTimerUrgency({ enabled: true, remainingSeconds: 0, totalSeconds: 2400 }),
    'expired',
  );
  assert.equal(
    getTimerUrgency({ enabled: false, remainingSeconds: 0, totalSeconds: 0 }),
    'idle',
  );
  assert.equal(getRemainingRatio(600, 2400), 0.25);
  assert.equal(getTimerUrgencyLabel('critical', false), 'Final stretch');
  assert.equal(getTimerUrgencyLabel('warning', true), 'Paused');
});

test('wall-clock timer stays accurate across screensaver, sleep, and background jumps', () => {
  const t0 = 1_700_000_000_000;
  const state = createWallClockTimer(600, { running: true, nowMs: t0 });

  const initial = readWallClockTimer(state, t0);
  assert.equal(initial.remainingSeconds, 600);
  assert.equal(initial.elapsedSeconds, 0);
  assert.equal(initial.expired, false);

  // Laptop enters screensaver / sleep for 3 minutes 15 seconds without intermediate ticks
  const afterScreensaver = readWallClockTimer(state, t0 + 195_000);
  assert.equal(afterScreensaver.remainingSeconds, 405);
  assert.equal(afterScreensaver.elapsedSeconds, 195);
  assert.equal(afterScreensaver.expired, false);

  // Laptop stays asleep past the full 10-minute countdown (12 minutes total elapsed)
  const afterExpiry = readWallClockTimer(state, t0 + 720_000);
  assert.equal(afterExpiry.remainingSeconds, 0);
  assert.equal(afterExpiry.elapsedSeconds, 720);
  assert.equal(afterExpiry.expired, true);
});

test('wall-clock timer pause and resume freeze time accurately and handle backward clock skew', () => {
  const t0 = 1_700_000_000_000;
  let state = createWallClockTimer(120, { running: true, nowMs: t0 });

  // Backward clock skew never adds extra time or produces negative elapsed seconds
  const skewed = readWallClockTimer(state, t0 - 5_000);
  assert.equal(skewed.remainingSeconds, 120);
  assert.equal(skewed.elapsedSeconds, 0);

  // Pause after 12.4 seconds
  state = pauseWallClockTimer(state, t0 + 12_400);
  const pausedReading = readWallClockTimer(state, t0 + 300_000);
  assert.equal(pausedReading.remainingSeconds, 108);
  assert.equal(pausedReading.elapsedSeconds, 12);

  // Resume 5 minutes later; 7.6 seconds after resume -> 20.0s total elapsed, 100s remaining
  state = resumeWallClockTimer(state, t0 + 312_400);
  const resumedReading = readWallClockTimer(state, t0 + 320_000);
  assert.equal(resumedReading.remainingSeconds, 100);
  assert.equal(resumedReading.elapsedSeconds, 20);

  // Resetting countdown while preserving elapsed time (quiz preset switch)
  state = resetWallClockCountdown(state, 300, {
    running: true,
    preserveElapsed: true,
    nowMs: t0 + 320_000,
  });
  const afterReset = readWallClockTimer(state, t0 + 330_000);
  assert.equal(afterReset.remainingSeconds, 290);
  assert.equal(afterReset.elapsedSeconds, 30);

  // Full reset (retake / descriptive reset) clears elapsed and stops if running: false
  const fullReset = resetWallClockCountdown(state, 180, {
    running: false,
    preserveElapsed: false,
    nowMs: t0 + 330_000,
  });
  const stoppedReading = readWallClockTimer(fullReset, t0 + 400_000);
  assert.equal(stoppedReading.remainingSeconds, 180);
  assert.equal(stoppedReading.elapsedSeconds, 0);
});

