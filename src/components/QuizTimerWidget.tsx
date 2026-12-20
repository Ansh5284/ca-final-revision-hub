import { useState, type FormEvent } from 'react';
import { Clock, Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  formatElapsedDuration,
  formatTimerClock,
  getRemainingRatio,
  getTimerUrgency,
  getTimerUrgencyLabel,
  parseCustomMinutesToSeconds,
  TIMER_LIMITS,
  type TimerUrgency,
} from '../utils/quizTimer';

interface QuizTimerWidgetProps {
  questionCount: number;
  timerEnabled: boolean;
  totalSeconds: number;
  remainingSeconds: number;
  elapsedSeconds: number;
  isPaused: boolean;
  isCompleted: boolean;
  isCustomDuration: boolean;
  onTogglePause: () => void;
  onResetTimer: () => void;
  onApplyPresetSeconds: (seconds: number, isCustom: boolean) => void;
  onDisableTimer: () => void;
}

const URGENCY_TEXT_CLASS: Record<TimerUrgency, string> = {
  idle: 'text-slate-400',
  normal: 'text-slate-900',
  warning: 'text-amber-700',
  critical: 'text-red-700',
  expired: 'text-red-700',
};

const URGENCY_LABEL_CLASS: Record<TimerUrgency, string> = {
  idle: 'text-slate-500',
  normal: 'text-slate-500',
  warning: 'text-amber-700 font-semibold',
  critical: 'text-red-700 font-semibold',
  expired: 'text-red-700 font-semibold',
};

const URGENCY_BAR_CLASS: Record<TimerUrgency, string> = {
  idle: 'bg-slate-200',
  normal: 'bg-[#2563EB]',
  warning: 'bg-amber-500',
  critical: 'bg-red-600',
  expired: 'bg-red-600',
};

export function QuizTimerWidget({
  questionCount,
  timerEnabled,
  totalSeconds,
  remainingSeconds,
  elapsedSeconds,
  isPaused,
  isCompleted,
  isCustomDuration,
  onTogglePause,
  onResetTimer,
  onApplyPresetSeconds,
  onDisableTimer,
}: QuizTimerWidgetProps) {
  const defaultMinutes = Math.min(TIMER_LIMITS.maxCustomMinutes, Math.max(2, questionCount * 2));
  const standardFastMinutes = Math.min(
    TIMER_LIMITS.maxCustomMinutes,
    Math.max(1, Math.ceil(questionCount * 1.5)),
  );
  const sprintMinutes = Math.min(TIMER_LIMITS.maxCustomMinutes, Math.max(1, questionCount));

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customInput, setCustomInput] = useState(String(Math.round(totalSeconds / 60) || defaultMinutes));
  const [inputError, setInputError] = useState<string | null>(null);

  const urgency = getTimerUrgency({
    enabled: timerEnabled,
    remainingSeconds,
    totalSeconds,
  });
  const remainingRatio = timerEnabled ? getRemainingRatio(remainingSeconds, totalSeconds) : 0;
  const statusLabel = isCompleted
    ? elapsedSeconds > 0
      ? `Finished · ${formatElapsedDuration(elapsedSeconds)}`
      : 'Saved Review'
    : getTimerUrgencyLabel(urgency, isPaused);

  const handleOpenCustomToggle = () => {
    setShowCustomForm((prev) => {
      if (!prev) {
        setCustomInput(String(Math.max(1, Math.round(totalSeconds / 60))));
        setInputError(null);
      }
      return !prev;
    });
  };

  const handleCustomSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMinutesToSeconds(customInput);
    if (!parsed.valid || !parsed.seconds) {
      setInputError(parsed.error || 'Enter valid minutes.');
      return;
    }
    setInputError(null);
    onApplyPresetSeconds(parsed.seconds, parsed.minutes !== defaultMinutes);
    setShowCustomForm(false);
  };

  return (
    <div
      aria-label="Quiz countdown timer"
      className="px-4 py-3.5 border-b border-slate-100 bg-slate-50/40 space-y-2.5"
    >
      {/* Top row: Label + Adjust trigger */}
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <span>Quiz Timer</span>
        </span>

        {!isCompleted && (
          <button
            type="button"
            onClick={handleOpenCustomToggle}
            aria-expanded={showCustomForm}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>{showCustomForm ? 'Done' : 'Custom'}</span>
          </button>
        )}
      </div>

      {/* Main Countdown Display (Large, Clear, Tabular — Zero Jitter) */}
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p
            className={`text-[30px] leading-none font-mono font-bold tracking-tight tabular-nums transition-colors ${
              isCompleted
                ? 'text-slate-700'
                : isPaused && timerEnabled
                  ? 'text-slate-400'
                  : URGENCY_TEXT_CLASS[urgency]
            }`}
          >
            {timerEnabled ? formatTimerClock(remainingSeconds) : '--:--'}
          </p>
          <p className="text-[11px] mt-1.5 flex items-center gap-1.5 font-mono tabular-nums">
            <span className={isCompleted ? 'text-slate-500' : URGENCY_LABEL_CLASS[urgency]}>
              {statusLabel}
            </span>
            {timerEnabled && !isCompleted && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-400">
                  {isCustomDuration ? `${Math.round(totalSeconds / 60)}m custom` : '2 min/Q'}
                </span>
              </>
            )}
          </p>
        </div>

        {/* Quiet Pause / Reset Controls */}
        {!isCompleted && timerEnabled && (
          <div className="flex items-center gap-1 shrink-0 pb-0.5">
            {urgency !== 'expired' && (
              <button
                type="button"
                onClick={onTogglePause}
                aria-label={isPaused ? 'Resume timer' : 'Pause timer'}
                title={isPaused ? 'Resume timer' : 'Pause timer'}
                className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
              >
                {isPaused ? (
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onResetTimer}
              aria-label="Reset timer"
              title="Reset timer"
              className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Smooth Depleting Time Bar — Quietly Shows Time Slipping Away */}
      {timerEnabled && (
        <div
          role="progressbar"
          aria-label="Remaining quiz time"
          aria-valuemin={0}
          aria-valuemax={totalSeconds}
          aria-valuenow={remainingSeconds}
          className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-[width,background-color] duration-1000 ease-linear ${
              isPaused ? 'bg-slate-400' : URGENCY_BAR_CLASS[urgency]
            }`}
            style={{ width: `${remainingRatio * 100}%` }}
          />
        </div>
      )}

      {!isCompleted && urgency === 'expired' && (
        <p className="text-[11px] text-red-700 leading-snug">
          Time elapsed — you can still finish reviewing or submit when ready.
        </p>
      )}

      {/* Inline Custom Timer Adjuster */}
      {!isCompleted && showCustomForm && (
        <div className="pt-2 border-t border-slate-200/80 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                onApplyPresetSeconds(defaultMinutes * 60, false);
                setShowCustomForm(false);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                timerEnabled && !isCustomDuration
                  ? 'bg-[#2563EB] text-white font-semibold'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              2m/Q ({defaultMinutes}m)
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyPresetSeconds(standardFastMinutes * 60, true);
                setShowCustomForm(false);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                timerEnabled && totalSeconds === standardFastMinutes * 60 && isCustomDuration
                  ? 'bg-[#2563EB] text-white font-semibold'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              1.5m/Q ({standardFastMinutes}m)
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyPresetSeconds(sprintMinutes * 60, true);
                setShowCustomForm(false);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                timerEnabled && totalSeconds === sprintMinutes * 60 && isCustomDuration
                  ? 'bg-[#2563EB] text-white font-semibold'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              1m/Q ({sprintMinutes}m)
            </button>
            <button
              type="button"
              onClick={() => {
                onDisableTimer();
                setShowCustomForm(false);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                !timerEnabled
                  ? 'bg-slate-800 text-white font-semibold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              Off
            </button>
          </div>

          <form onSubmit={handleCustomSubmit} className="flex items-center gap-1.5">
            <label htmlFor="desktop-custom-timer-mins" className="sr-only">
              Custom timer minutes
            </label>
            <input
              id="desktop-custom-timer-mins"
              type="number"
              min={TIMER_LIMITS.minCustomMinutes}
              max={TIMER_LIMITS.maxCustomMinutes}
              step={1}
              value={customInput}
              onChange={(e) => {
                setCustomInput(e.target.value);
                setInputError(null);
              }}
              placeholder="Mins"
              className="w-20 h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
            <span className="text-[11px] text-slate-500">min</span>
            <button
              type="submit"
              className="ml-auto px-2.5 h-8 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              Set
            </button>
          </form>

          {inputError && (
            <p role="alert" className="text-[11px] text-red-700">
              {inputError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
