import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatElapsedDuration,
  formatTimerClock,
  getDefaultTimerSeconds,
  getRemainingRatio,
  getTimerUrgency,
  getTimerUrgencyLabel,
  parseCustomMinutesToSeconds,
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
