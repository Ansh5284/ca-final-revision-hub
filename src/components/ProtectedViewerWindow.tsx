import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  Film,
  GripHorizontal,
  Headphones,
  ListPlus,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  MonitorPlay,
  PanelRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ChapterGroup, RevisionArtifact, ViewerWindowInstance } from '../types/archive';
import {
  ensureStandaloneAudioBuffered,
  getAudioBufferSnapshot,
  retryAudioTrackBuffer,
  subscribeAudioMemoryCache,
  type AudioBufferSnapshot,
} from '../services/audioMemoryCache';
import { isHarmlessAudioPlayError } from '../utils/audioBufferWindow';
import { DEFAULT_AUDIO_PLAYBACK_SPEED } from '../utils/audioQueue';
import { getAdjacentArtifact } from '../utils/viewerNavigation';
import {
  buildStandaloneViewerUrl,
  clampWindowRect,
  type WindowRect,
} from '../utils/windowManager';

export const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;

interface ProtectedViewerWindowProps {
  windowInstance: ViewerWindowInstance;
  subjectChapters: ChapterGroup[];
  isFocused: boolean;
  standaloneMode?: boolean;
  onFocus: () => void;
  onMoveResize: (rect: WindowRect) => void;
  onToggleMaximize: () => void;
  onMinimize?: () => void;
  onClose: () => void;
  onSelectArtifactInWindow: (next: RevisionArtifact) => void;
  onSelectChapterInWindow: (nextChapter: ChapterGroup) => void;
  onOpenArtifactInNewWindow?: (next: RevisionArtifact) => void;
  onPlayAudioInBackground?: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  onQueueAudio?: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  hubReturnUrl?: string;
}

type ResizeDirection = 'e' | 's' | 'w' | 'se' | 'sw';

function formatChapterOptionLabel(ch: ChapterGroup): string {
  if (ch.sectionKind !== 'chapter') return `${ch.title} (${ch.allArtifacts.length})`;
  if (ch.chapterNumber !== null) {
    const prefix = ch.partLabel?.includes('Part B')
      ? `Part B · Ch ${ch.chapterNumber}`
      : `Ch ${ch.chapterNumber}`;
    return `${prefix}. ${ch.title} (${ch.allArtifacts.length})`;
  }
  return `${ch.title} (${ch.allArtifacts.length})`;
}

function getCategoryDisplay(category: RevisionArtifact['category']): string {
  switch (category) {
    case 'slides':
      return 'Slide deck';
    case 'infographic':
      return 'Infographic';
    case 'audio':
      return 'Audio overview';
    case 'video':
      return 'Video overview';
    case 'practice_qa':
      return 'Practice Q&A';
    case 'suggested_answers':
      return 'Suggested Answers';
    default:
      return 'Module & notes';
  }
}

function parseTimestampToSeconds(label: string): number {
  const parts = label.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function formatSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function IndAs115FiveStepDiagram() {
  const steps = [
    {
      num: '01',
      title: 'Identify Contract',
      note: 'Para 9: Approval, rights, payment terms, commercial substance, probable collectability',
    },
    {
      num: '02',
      title: 'Performance Obligations',
      note: 'Para 22–30: Distinct goods/services (capable of being distinct + distinct in context)',
    },
    {
      num: '03',
      title: 'Transaction Price',
      note: 'Para 47–72: Variable consideration constraint, financing component, non-cash consideration',
    },
    {
      num: '04',
      title: 'Allocate to Obligations',
      note: 'Para 73–86: Relative Standalone Selling Price (SSP); discount & variable allocation',
    },
    {
      num: '05',
      title: 'Recognize Revenue',
      note: 'Para 31–38: Transfer of Control — Over Time (3 criteria) or Point in Time',
    },
  ];

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 sm:p-7 space-y-5">
      <div className="text-center space-y-1">
        <p className="font-mono text-xs text-[#2563EB] font-medium">
          Ind AS 115 · Visual Revision Chart
        </p>
        <h4 className="text-lg font-bold text-slate-900">
          Five-Step Revenue Recognition Architecture
        </h4>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        {steps.map((step) => (
          <div
            key={step.num}
            className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
          >
            <div>
              <p className="font-mono text-xs font-semibold text-[#2563EB]">Step {step.num}</p>
              <p className="text-sm font-bold text-slate-900 mt-1">{step.title}</p>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">{step.note}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
        <div>
          <p className="font-semibold text-slate-900">Principal vs Agent</p>
          <p className="mt-1">Control before transfer &rarr; Gross revenue; otherwise Net commission.</p>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Warranties</p>
          <p className="mt-1">Assurance-type &rarr; Ind AS 37 provision; Service-type &rarr; Separate PO.</p>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Contract Costs</p>
          <p className="mt-1">Incremental acquisition costs &rarr; Capitalize (exempt if &le; 1 year).</p>
        </div>
      </div>
    </div>
  );
}

function DemoMediaPlayer({ artifact }: { artifact: RevisionArtifact }) {
  const isVideo = artifact.category === 'video';
  const totalSeconds = useMemo(() => {
    const raw = artifact.demoContent?.durationLabel || '08:30';
    return Math.max(60, parseTimestampToSeconds(raw));
  }, [artifact.demoContent?.durationLabel]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [speed, setSpeed] = useState<number>(DEFAULT_AUDIO_PLAYBACK_SPEED);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentSec(0);
    setSpeed(DEFAULT_AUDIO_PLAYBACK_SPEED);
  }, [artifact.id]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        const next = prev + speed;
        if (next >= totalSeconds) {
          setIsPlaying(false);
          return totalSeconds;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, totalSeconds]);

  const chapters = artifact.demoContent?.mediaChapters || [];
  const activeChapterIdx = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (currentSec >= parseTimestampToSeconds(chapters[i].timestamp)) {
        idx = i;
      }
    }
    return idx;
  }, [chapters, currentSec]);

  const progressPct = totalSeconds > 0 ? Math.min(100, (currentSec / totalSeconds) * 100) : 0;

  const bars = [
    24, 48, 36, 68, 84, 52, 74, 92, 60, 44, 78, 96, 66, 54, 88, 72, 40, 62, 82, 58, 70, 90, 46,
    34, 64, 76, 50, 42,
  ];

  return (
    <div className="mx-auto max-w-3xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Visual Stage */}
      <div
        className={`p-6 sm:p-8 border-b border-slate-200 ${
          isVideo ? 'bg-slate-900 text-white' : 'bg-gradient-to-br from-[#EFF6FF] via-white to-violet-50/70'
        }`}
      >
        <div className="flex items-center justify-between gap-3 mb-5">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
              isVideo ? 'text-blue-300' : 'text-[#2563EB]'
            }`}
          >
            {isVideo ? (
              <Film className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Headphones className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isVideo ? 'Video Overview · Streamed' : 'Audio Overview · Streamed'}</span>
          </span>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-mono ${
              isVideo ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            <Lock className="w-3 h-3" aria-hidden="true" />
            <span>View-only · No download</span>
          </span>
        </div>

        {isVideo ? (
          <div className="rounded-xl border border-slate-700/80 bg-slate-950/90 aspect-video flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center shadow-lg">
              {isPlaying ? (
                <Pause className="w-6 h-6" aria-hidden="true" />
              ) : (
                <Play className="w-6 h-6 ml-0.5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1 max-w-lg">
              <p className="text-xs font-mono text-blue-300 uppercase tracking-wider">
                {chapters[activeChapterIdx]
                  ? `${chapters[activeChapterIdx].timestamp} · ${chapters[activeChapterIdx].label}`
                  : 'Walkthrough Preview'}
              </p>
              <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                {artifact.title}
              </h3>
            </div>
            {artifact.demoContent?.keyFormulaOrProvision && (
              <p className="font-mono text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-lg px-3.5 py-2 max-w-xl">
                {artifact.demoContent.keyFormulaOrProvision}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <h3 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                {artifact.title}
              </h3>
              {artifact.demoContent?.summary && (
                <p className="text-sm text-slate-600 leading-relaxed">
                  {artifact.demoContent.summary}
                </p>
              )}
            </div>
            {/* Interactive Waveform Visualization */}
            <div
              aria-hidden="true"
              className="h-16 flex items-end gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200/90"
            >
              {bars.map((heightPct, i) => {
                const barProgress = ((i + 1) / bars.length) * 100;
                const filled = barProgress <= progressPct;
                return (
                  <div
                    key={i}
                    className={`flex-1 rounded-full transition-colors duration-200 ${
                      filled ? 'bg-[#2563EB]' : 'bg-slate-200'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Controls Bar */}
        <div className="mt-5 space-y-3">
          <div className="flex items-center gap-3">
            <span
              className={`font-mono text-xs tabular-nums w-11 ${
                isVideo ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {formatSeconds(currentSec)}
            </span>
            <input
              type="range"
              min={0}
              max={totalSeconds}
              value={Math.floor(currentSec)}
              onChange={(e) => setCurrentSec(Number(e.target.value))}
              aria-label="Seek media timeline"
              className="flex-1 accent-[#2563EB] cursor-pointer"
            />
            <span
              className={`font-mono text-xs tabular-nums w-11 text-right ${
                isVideo ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {formatSeconds(totalSeconds)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentSec((s) => Math.max(0, s - 15))}
                aria-label="Rewind 15 seconds"
                className={`p-2 rounded-lg border transition-colors ${
                  isVideo
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause overview' : 'Play overview'}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{currentSec > 0 ? 'Resume' : 'Play'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setCurrentSec((s) => Math.min(totalSeconds, s + 15))}
                aria-label="Forward 15 seconds"
                className={`p-2 rounded-lg border transition-colors ${
                  isVideo
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <RotateCw className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Playback speed"
                className={`inline-flex items-center rounded-lg border p-0.5 ${
                  isVideo
                    ? 'border-slate-700 bg-slate-950/60'
                    : 'border-slate-200 bg-white'
                }`}
              >
                {PLAYBACK_SPEEDS.map((rate) => {
                  const active = speed === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setSpeed(rate)}
                      aria-pressed={active}
                      aria-label={`Set playback speed to ${rate}x`}
                      className={`px-2 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : isVideo
                            ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      {rate}x
                    </button>
                  );
                })}
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs ${
                  isVideo ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stream</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Chapter Markers & Notes */}
      <div className="p-6 space-y-5">
        {chapters.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Chapter Timestamps
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {chapters.map((ch, idx) => {
                const isActive = idx === activeChapterIdx;
                return (
                  <button
                    key={ch.timestamp}
                    type="button"
                    onClick={() => {
                      setCurrentSec(parseTimestampToSeconds(ch.timestamp));
                      setIsPlaying(true);
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors ${
                      isActive
                        ? 'bg-[#EFF6FF] border-blue-200 text-[#1D4ED8]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold shrink-0">{ch.timestamp}</span>
                    <span className="text-xs font-medium truncate">{ch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {artifact.demoContent?.sections && artifact.demoContent.sections.length > 0 && (
          <div className="space-y-4">
            {artifact.demoContent.sections.map((sec) => (
              <section key={sec.heading} className="space-y-1.5">
                <h4 className="text-sm font-bold text-slate-900">{sec.heading}</h4>
                <ul className="space-y-1.5 pl-5 list-disc text-xs sm:text-sm text-slate-700">
                  {sec.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            Live audio (.mp3, .m4a, .wav) and video (.mp4, .webm, .mov) files placed in your Drive
            revision folders stream directly here without downloads.
          </span>
          <span className="font-mono font-medium text-slate-600">VIEW-ONLY STREAM</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Custom View-Only HTML5 Audio Stream Player for live Google Drive audio files.
 * Provides native pitch-preserved 1x / 1.25x / 1.5x / 1.75x / 2x playback speeds with zero download button,
 * and falls back seamlessly to the Google Drive /preview iframe if direct streaming is unavailable.
 */
function LiveDriveAudioPlayer({
  artifact,
  isInteracting,
}: {
  artifact: RevisionArtifact;
  isInteracting: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const decodeRetryRef = useRef(false);
  const [bufferSnap, setBufferSnap] = useState<AudioBufferSnapshot | null>(() =>
    getAudioBufferSnapshot(artifact.id),
  );
  const [forcedFallback, setForcedFallback] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [speed, setSpeed] = useState<number>(DEFAULT_AUDIO_PLAYBACK_SPEED);

  useEffect(() => {
    decodeRetryRef.current = false;
    setForcedFallback(false);
    setIsPlaying(false);
    setCurrentSec(0);
    setDurationSec(0);

    ensureStandaloneAudioBuffered(artifact);
    setBufferSnap(getAudioBufferSnapshot(artifact.id));

    return subscribeAudioMemoryCache(() => {
      setBufferSnap(getAudioBufferSnapshot(artifact.id));
    });
  }, [artifact]);

  const audioSrc = bufferSnap?.status === 'ready' ? bufferSnap.objectUrl : null;
  const isLoadingStream = !forcedFallback && (!bufferSnap || bufferSnap.status === 'loading');
  const useIframeFallback = forcedFallback || bufferSnap?.status === 'error';

  // Apply chosen playback speed with pitch preservation whenever speed changes
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = speed;
    if ('preservesPitch' in el) {
      el.preservesPitch = true;
    }
  }, [speed, audioSrc]);

  if (useIframeFallback && artifact.drivePreviewUrl) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
          <span>Google Drive fallback player active (speed controls unavailable in Drive iframe).</span>
          <button
            type="button"
            onClick={() => {
              decodeRetryRef.current = false;
              setForcedFallback(false);
              retryAudioTrackBuffer(artifact, true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-blue-200 text-[#1D4ED8] font-semibold hover:bg-blue-100 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry Native Player
          </button>
        </div>
        <div className="relative w-full h-full min-h-[360px] bg-white rounded-xl overflow-hidden border border-slate-200">
          <iframe
            title={artifact.title}
            src={artifact.drivePreviewUrl}
            className={`w-full h-full border-0 ${isInteracting ? 'pointer-events-none' : ''}`}
            allow="autoplay; fullscreen"
            sandbox="allow-scripts allow-same-origin"
          />
          <div
            aria-hidden="true"
            title="External pop-out and download are disabled"
            onContextMenu={(e) => e.preventDefault()}
            className="absolute top-0 right-0 w-20 h-14 bg-transparent cursor-not-allowed z-10"
          />
        </div>
      </div>
    );
  }

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = speed;
      if ('preservesPitch' in el) {
        el.preservesPitch = true;
      }
      el.play().catch((err: unknown) => {
        if (isHarmlessAudioPlayError(err)) {
          setIsPlaying(false);
          return;
        }
        setIsPlaying(false);
      });
    } else {
      el.pause();
    }
  };

  const seekBy = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    const maxVal = durationSec || el.duration || 0;
    const next = Math.min(Math.max(0, el.currentTime + delta), maxVal || el.currentTime + delta);
    el.currentTime = next;
    setCurrentSec(next);
  };

  const progressPct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
  const bars = [
    24, 48, 36, 68, 84, 52, 74, 92, 60, 44, 78, 96, 66, 54, 88, 72, 40, 62, 82, 58, 70, 90, 46,
    34, 64, 76, 50, 42,
  ];

  return (
    <div className="mx-auto max-w-3xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {audioSrc && (
        <audio
          key={audioSrc}
          ref={audioRef}
          src={audioSrc}
          preload="auto"
          controlsList="nodownload"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setDurationSec(Number.isFinite(el.duration) ? el.duration : 0);
            el.playbackRate = speed;
            if ('preservesPitch' in el) {
              el.preservesPitch = true;
            }
          }}
          onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
          onPlay={(e) => {
            if (e.currentTarget.playbackRate !== speed) {
              e.currentTarget.playbackRate = speed;
            }
            setIsPlaying(true);
          }}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onError={() => {
            if (!decodeRetryRef.current) {
              decodeRetryRef.current = true;
              retryAudioTrackBuffer(artifact, true);
              return;
            }
            setForcedFallback(true);
          }}
          className="hidden"
        />
      )}

      <div className="p-6 sm:p-8 bg-gradient-to-br from-[#EFF6FF] via-white to-violet-50/70 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB]">
            <Headphones className="w-4 h-4" aria-hidden="true" />
            <span>
              {isLoadingStream
                ? bufferSnap?.progress !== null && bufferSnap?.progress !== undefined
                  ? `Audio Overview · Buffering in memory (${bufferSnap.progress}%)`
                  : 'Audio Overview · Loading into memory…'
                : 'Audio Overview · Buffered in Memory'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500">
            <Lock className="w-3 h-3" aria-hidden="true" />
            <span>View-only · No download</span>
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
            {artifact.title}
          </h3>
          <p className="font-mono text-xs text-slate-500 truncate">
            {artifact.folderBreadcrumb.join(' / ')} · {artifact.rawFileName}
          </p>
        </div>

        <div
          aria-hidden="true"
          className="h-16 flex items-end gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200/90"
        >
          {bars.map((heightPct, i) => {
            const barProgress = ((i + 1) / bars.length) * 100;
            const filled = barProgress <= progressPct;
            return (
              <div
                key={i}
                className={`flex-1 rounded-full transition-colors duration-200 ${
                  filled ? 'bg-[#2563EB]' : 'bg-slate-200'
                }`}
                style={{ height: `${heightPct}%` }}
              />
            );
          })}
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs tabular-nums w-11 text-slate-600">
              {formatSeconds(currentSec)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(durationSec))}
              value={Math.floor(currentSec)}
              disabled={!durationSec}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = next;
                setCurrentSec(next);
              }}
              aria-label="Seek audio timeline"
              className="flex-1 accent-[#2563EB] cursor-pointer disabled:opacity-50"
            />
            <span className="font-mono text-xs tabular-nums w-11 text-right text-slate-600">
              {durationSec ? formatSeconds(durationSec) : '--:--'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => seekBy(-15)}
                aria-label="Rewind 15 seconds"
                className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={isLoadingStream}
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause overview' : 'Play overview'}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{isLoadingStream ? 'Loading...' : currentSec > 0 ? 'Resume' : 'Play'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => seekBy(15)}
                aria-label="Forward 15 seconds"
                className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RotateCw className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div
              role="group"
              aria-label="Playback speed"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
            >
              {PLAYBACK_SPEEDS.map((rate) => {
                const active = speed === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setSpeed(rate)}
                    aria-pressed={active}
                    aria-label={`Set playback speed to ${rate}x`}
                    className={`px-2 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="px-6 py-3.5 border-t border-slate-200 bg-white text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>Buffered locally in memory with adjustable playback speed (1x–2x).</span>
        {artifact.drivePreviewUrl && (
          <button
            type="button"
            onClick={() => setForcedFallback(true)}
            className="text-[#2563EB] hover:underline font-medium cursor-pointer"
          >
            Switch to Drive player
          </button>
        )}
      </div>
    </div>
  );
}

export function ProtectedViewerWindow({
  windowInstance,
  subjectChapters,
  isFocused,
  standaloneMode = false,
  onFocus,
  onMoveResize,
  onToggleMaximize,
  onMinimize,
  onClose,
  onSelectArtifactInWindow,
  onSelectChapterInWindow,
  onOpenArtifactInNewWindow,
  onPlayAudioInBackground,
  onQueueAudio,
  hubReturnUrl,
}: ProtectedViewerWindowProps) {
  const { artifact, chapter, x, y, width, height, zIndex, isMaximized } = windowInstance;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(100);
  const [imgError, setImgError] = useState(false);
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [railOpen, setRailOpen] = useState(() => standaloneMode || isMaximized || width >= 760);

  const externalModuleUrl = artifact.externalRedirectUrl || null;

  const prevArtifact = useMemo(
    () =>
      getAdjacentArtifact(chapter.allArtifacts, artifact.id, 'prev', {
        skipAudio: true,
        skipExternalModules: true,
      }),
    [chapter.allArtifacts, artifact.id],
  );
  const nextArtifact = useMemo(
    () =>
      getAdjacentArtifact(chapter.allArtifacts, artifact.id, 'next', {
        skipAudio: true,
        skipExternalModules: true,
      }),
    [chapter.allArtifacts, artifact.id],
  );

  const focusViewerSurface = useCallback(() => {
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setZoom(100);
    setImgError(false);
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
    if (isFocused || standaloneMode) {
      focusViewerSurface();
    }
  }, [artifact.id, isFocused, standaloneMode, focusViewerSurface]);

  // Automatically collapse companion rail on narrow resized windows so document has full width
  useEffect(() => {
    if (standaloneMode || isMaximized) {
      setRailOpen(true);
    } else if (width < 700) {
      setRailOpen(false);
    }
  }, [standaloneMode, isMaximized, width]);

  // Track native Fullscreen API state cleanly
  useEffect(() => {
    const handleFsChange = () => {
      const fsEl = document.fullscreenElement;
      setIsNativeFullscreen(Boolean(fsEl && containerRef.current && fsEl === containerRef.current));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Capture-phase keyboard shortcuts:
  // - ArrowLeft / ArrowRight trigger the Previous / Next artifact buttons cleanly
  // - Ctrl/Cmd + S/P/U remain blocked in view-only mode
  useEffect(() => {
    if (!isFocused && !standaloneMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        setShortcutNotice('Saving and printing are disabled for view-only revision artifacts.');
        window.setTimeout(() => setShortcutNotice(null), 3000);
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      if (tag === 'SELECT' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;

      // Plain Left / Right arrow keys activate the Previous / Next artifact buttons
      if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft' && prevArtifact) {
          e.preventDefault();
          e.stopPropagation();
          onSelectArtifactInWindow(prevArtifact);
          return;
        }
        if (e.key === 'ArrowRight' && nextArtifact) {
          e.preventDefault();
          e.stopPropagation();
          onSelectArtifactInWindow(nextArtifact);
          return;
        }      
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    isFocused,
    standaloneMode,
    prevArtifact,
    nextArtifact,
    onSelectArtifactInWindow,
  ]);

  const isMobileViewport =
    typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  const fillViewport = standaloneMode || isMaximized || isMobileViewport;

  const standaloneUrl = useMemo(
    () => buildStandaloneViewerUrl(artifact, chapter),
    [artifact, chapter],
  );

  const handleToggleFullscreenClick = () => {
    if (isNativeFullscreen) {
      document.exitFullscreen?.().catch(() => {});
      if (isMaximized) onToggleMaximize();
      return;
    }

    if (standaloneMode) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => {});
      }
      return;
    }

    onToggleMaximize();
    if (!isMaximized && containerRef.current?.requestFullscreen) {
      containerRef.current.requestFullscreen().catch(() => {
        // Fallback already handled cleanly by fixed inset-0 maximized layout
      });
    }
  };

  // Drag handler on window title bar
  const handleTitlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fillViewport) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, select')) return;

    e.preventDefault();
    onFocus();
    setIsInteracting(true);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startRect: WindowRect = { x, y, width, height };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startClientX;
      const dy = moveEvent.clientY - startClientY;
      const clamped = clampWindowRect(
        {
          x: startRect.x + dx,
          y: startRect.y + dy,
          width: startRect.width,
          height: startRect.height,
        },
        { width: window.innerWidth, height: window.innerHeight },
      );
      onMoveResize(clamped);
    };

    const onPointerUp = () => {
      setIsInteracting(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Resize handler on edges & corners
  const startResize = (dir: ResizeDirection) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fillViewport) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    setIsInteracting(true);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startRect: WindowRect = { x, y, width, height };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startClientX;
      const dy = moveEvent.clientY - startClientY;

      let nextX = startRect.x;
      let nextY = startRect.y;
      let nextW = startRect.width;
      let nextH = startRect.height;

      if (dir.includes('e')) {
        nextW = startRect.width + dx;
      }
      if (dir.includes('s')) {
        nextH = startRect.height + dy;
      }
      if (dir.includes('w')) {
        const proposedW = startRect.width - dx;
        if (proposedW >= 360) {
          nextW = proposedW;
          nextX = startRect.x + dx;
        }
      }

      const clamped = clampWindowRect(
        { x: nextX, y: nextY, width: nextW, height: nextH },
        { width: window.innerWidth, height: window.innerHeight },
      );
      onMoveResize(clamped);
    };

    const onPointerUp = () => {
      setIsInteracting(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const siblingFiles = chapter.allArtifacts;
  const hasCompanionRail = siblingFiles.length > 1 || subjectChapters.length > 1;
  const isMediaCategory = artifact.category === 'audio' || artifact.category === 'video';

  const handleReturnToHub = () => {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.focus();
      }
    } catch {
      // Ignore cross-window focus restriction
    }
    window.close();
    // Fallback only when the standalone tab was opened directly without a parent Hub tab
    window.setTimeout(() => {
      if (!window.closed && hubReturnUrl) {
        window.location.assign(hubReturnUrl);
      }
    }, 200);
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="dialog"
      aria-modal={standaloneMode || isMaximized}
      aria-label={`Viewer window: ${artifact.title}`}
      data-testid="viewer-window"
      data-artifact-id={artifact.id}
      data-maximized={isMaximized ? 'true' : 'false'}
      onPointerDown={onFocus}
      onContextMenu={(e) => e.preventDefault()}
      style={
        fillViewport
          ? { zIndex: standaloneMode ? 50 : 900 }
          : {
              left: `${x}px`,
              top: `${y}px`,
              width: `${width}px`,
              height: `${height}px`,
              zIndex,
            }
      }
      className={`fixed flex flex-col bg-slate-50 select-none protected-viewer-surface overflow-hidden outline-none ${
        fillViewport
          ? 'inset-0 rounded-none border-0'
          : `rounded-2xl border shadow-2xl ${
              isFocused
                ? 'border-blue-400/90 ring-2 ring-[#2563EB]/20'
                : 'border-slate-300 shadow-xl'
            }`
      }`}
    >
      {/* Draggable Title Bar */}
      <div
        data-testid="window-drag-handle"
        data-tour={isFocused ? 'viewer-header' : undefined}
        onPointerDown={handleTitlePointerDown}
        onDoubleClick={() => {
          if (!standaloneMode && !isMobileViewport) onToggleMaximize();
        }}
        className={`px-3.5 sm:px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2.5 shrink-0 ${
          fillViewport ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {!fillViewport && (
            <GripHorizontal
              className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 shrink-0">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>View Only</span>
              </span>
              {artifact.standards.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#2563EB] shrink-0">
                    {artifact.standards.slice(0, 2).join(' / ')}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="truncate hidden sm:inline">{chapter.title}</span>
            </div>
            <h2 className="text-sm sm:text-[15px] font-bold text-slate-900 truncate leading-tight mt-0.5">
              {artifact.title}
            </h2>
          </div>
        </div>

        {/* Window Controls */}
        <div
          data-tour={isFocused ? 'viewer-window-actions' : undefined}
          className="flex items-center gap-1.5 shrink-0"
        >
          {/* Quick Previous / Next Artifact Switcher (also bound to Left / Right arrow keys) */}
          {(prevArtifact || nextArtifact) && (
            <div
              role="group"
              aria-label="Switch chapter artifacts"
              data-tour={isFocused ? 'viewer-prev-next' : undefined}
              className="inline-flex items-center border border-slate-200 rounded-lg bg-slate-50"
            >
              <button
                type="button"
                disabled={!prevArtifact}
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (prevArtifact) onSelectArtifactInWindow(prevArtifact);
                  focusViewerSurface();
                }}
                aria-label="Previous artifact (Left arrow)"
                title={prevArtifact ? `Previous: ${prevArtifact.title} (←)` : 'No previous artifact'}
                className="p-1.5 text-slate-600 hover:text-[#2563EB] disabled:opacity-35 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!nextArtifact}
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (nextArtifact) onSelectArtifactInWindow(nextArtifact);
                  focusViewerSurface();
                }}
                aria-label="Next artifact (Right arrow)"
                title={nextArtifact ? `Next: ${nextArtifact.title} (→)` : 'No next artifact'}
                className="p-1.5 text-slate-600 hover:text-[#2563EB] disabled:opacity-35 transition-colors border-l border-slate-200 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Zoom controls for local/demo documents */}
          {!artifact.drivePreviewUrl && !isMediaCategory && (
            <div className="hidden md:inline-flex items-center border border-slate-200 rounded-lg bg-slate-50">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(70, z - 15))}
                aria-label={`Zoom out ${artifact.title}`}
                className="p-1.5 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-mono tabular-nums text-slate-800">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(160, z + 15))}
                aria-label={`Zoom in ${artifact.title}`}
                className="p-1.5 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {hasCompanionRail && (
            <button
              type="button"
              data-tour={isFocused ? 'viewer-rail-toggle' : undefined}
              onClick={() => setRailOpen((o) => !o)}
              aria-label={railOpen ? 'Hide chapter files sidebar' : 'Show chapter files sidebar'}
              title="Chapter & companion files"
              className={`p-1.5 rounded-lg border transition-colors ${
                railOpen
                  ? 'border-blue-200 bg-[#EFF6FF] text-[#2563EB]'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <PanelRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {!standaloneMode && !externalModuleUrl && (
            <a
              href={standaloneUrl}
              target="_blank"
              onClick={() => {
                // Close this floating window in the main Hub tab right after opening the dedicated tab
                window.setTimeout(() => onClose(), 60);
              }}
              aria-label={`Open ${artifact.title} in new tab`}
              title="Move to a dedicated view-only browser tab"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:text-[#2563EB] hover:border-blue-200 hover:bg-[#EFF6FF]/60 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">New tab</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreenClick}
            aria-label={
              isMaximized || isNativeFullscreen
                ? `Exit fullscreen for ${artifact.title}`
                : `Enter fullscreen for ${artifact.title}`
            }
            title={isMaximized || isNativeFullscreen ? 'Exit full screen' : 'Full screen'}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          >
            {isMaximized || isNativeFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {!standaloneMode && onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              aria-label={`Minimize ${artifact.title}`}
              title="Minimize to window bar"
              className="hidden sm:inline-flex p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            >
              <Minus className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {standaloneMode ? (
            <button
              type="button"
              onClick={handleReturnToHub}
              aria-label="Back to Hub"
              title="Close this tab and return to the original Hub tab"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Hub</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${artifact.title}`}
              title="Close window"
              className="inline-flex items-center justify-center p-1.5 rounded-lg text-slate-600 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {shortcutNotice && (
        <div
          role="status"
          className="px-4 py-1.5 bg-amber-50 border-b border-amber-200 text-xs font-medium text-amber-900 shrink-0"
        >
          {shortcutNotice}
        </div>
      )}

      {/* Main Content Area + Optional Companion Rail */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Transparent drag/resize capture shield so iframes never swallow pointer events */}
        {isInteracting && <div aria-hidden="true" className="absolute inset-0 z-30 bg-transparent" />}

        <div
          ref={bodyScrollRef}
          data-tour={isFocused ? 'viewer-body' : undefined}
          className="flex-1 min-h-0 overflow-auto relative bg-slate-100 p-3 sm:p-5"
        >
          {externalModuleUrl ? (
            <div className="mx-auto max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-xs my-6">
              <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] text-[#2563EB] mx-auto flex items-center justify-center">
                <BookOpen className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#2563EB] uppercase tracking-wider">
                  Official ICAI Study Material
                </p>
                <h3 className="text-lg font-bold text-slate-900">{artifact.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  ICAI holds copyright over official study modules, so module PDFs are not hosted or
                  embedded on this website. Access the official module directly on the ICAI BoS
                  Knowledge Portal.
                </p>
              </div>
              <a
                href={externalModuleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>Open on Official ICAI Portal</span>
              </a>
            </div>
          ) : artifact.drivePreviewUrl && artifact.category === 'audio' ? (
            <LiveDriveAudioPlayer artifact={artifact} isInteracting={isInteracting} />
          ) : artifact.drivePreviewUrl ? (
            <div className="relative w-full h-full min-h-[360px] bg-white rounded-xl overflow-hidden border border-slate-200">
              <iframe
                title={artifact.title}
                src={artifact.drivePreviewUrl}
                className={`w-full h-full border-0 ${isInteracting ? 'pointer-events-none' : ''}`}
                allow="autoplay; fullscreen"
                sandbox="allow-scripts allow-same-origin"
              />
              {/* Protective transparent shield over Drive iframe top-right pop-out corner */}
              <div
                aria-hidden="true"
                title="External pop-out and download are disabled"
                onContextMenu={(e) => e.preventDefault()}
                className="absolute top-0 right-0 w-20 h-14 bg-transparent cursor-not-allowed z-10"
              />
            </div>
          ) : isMediaCategory ? (
            <DemoMediaPlayer artifact={artifact} />
          ) : (
            <div
              className="mx-auto max-w-4xl bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6 transition-transform origin-top shadow-xs"
              style={{ transform: `scale(${zoom / 100})` }}
            >
              <div className="border-b border-slate-200 pb-4 space-y-2">
                <p className="font-mono text-xs text-slate-500">
                  {artifact.folderBreadcrumb.join(' / ')} · {artifact.rawFileName}
                </p>
                <h3 className="text-lg sm:text-2xl font-bold text-slate-900">{artifact.title}</h3>
                {artifact.demoContent?.summary && (
                  <p className="text-sm leading-relaxed text-slate-600">
                    {artifact.demoContent.summary}
                  </p>
                )}
              </div>

              {artifact.demoContent?.keyFormulaOrProvision && (
                <div className="p-4 rounded-xl bg-[#EFF6FF] border border-blue-200">
                  <p className="text-xs font-semibold text-[#1D4ED8] mb-1">
                    Core Provision / Formula
                  </p>
                  <p className="font-mono text-xs sm:text-sm text-slate-900 leading-relaxed">
                    {artifact.demoContent.keyFormulaOrProvision}
                  </p>
                </div>
              )}

              {artifact.demoContent?.svgDiagramId === 'indas115_five_step' && (
                <IndAs115FiveStepDiagram />
              )}

              {artifact.demoContent?.imageUrl && !imgError && (
                <figure className="space-y-2">
                  <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                    <img
                      src={artifact.demoContent.imageUrl}
                      alt={artifact.title}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="w-full h-auto object-contain pointer-events-none"
                    />
                  </div>
                  <figcaption className="text-xs text-slate-500 text-center">
                    View-only revision figure · Right-click and image saving disabled
                  </figcaption>
                </figure>
              )}

              {artifact.demoContent?.sections && artifact.demoContent.sections.length > 0 && (
                <div className="space-y-5">
                  {artifact.demoContent.sections.map((sec) => (
                    <section key={sec.heading} className="space-y-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="text-base font-bold text-slate-900">{sec.heading}</h4>
                        {sec.standardNote && (
                          <span className="font-mono text-xs text-[#2563EB]">
                            {sec.standardNote}
                          </span>
                        )}
                      </div>
                      <ul className="space-y-1.5 pl-5 list-disc text-sm leading-relaxed text-slate-700">
                        {sec.points.map((pt) => (
                          <li key={pt}>{pt}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                <span>
                  When connected to Google Drive, full PDFs, slides, infographics, audio, and video
                  stream directly here with no file size cap.
                </span>
                <span className="font-mono font-medium text-slate-600">VIEW-ONLY MODE</span>
              </div>
            </div>
          )}
        </div>

        {/* Companion Chapter Files Rail (with inline Chapter Switcher) */}
        {hasCompanionRail && railOpen && (
          <aside
            aria-label="Related files in this chapter"
            data-tour={isFocused ? 'viewer-rail' : undefined}
            className="w-full lg:w-68 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white p-3.5 overflow-y-auto shrink-0 space-y-3 max-h-56 lg:max-h-none"
          >
            <div className="space-y-1.5">
              <label
                htmlFor={`viewer-chapter-select-${windowInstance.windowId}`}
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-400"
              >
                Chapter
              </label>
              {subjectChapters.length > 1 ? (
                <select
                  id={`viewer-chapter-select-${windowInstance.windowId}`}
                  aria-label="Switch chapter in viewer"
                  value={chapter.chapterKey}
                  onChange={(e) => {
                    const nextCh = subjectChapters.find((c) => c.chapterKey === e.target.value);
                    e.currentTarget.blur();
                    if (nextCh && nextCh.allArtifacts.length > 0) {
                      onSelectChapterInWindow(nextCh);
                    }
                    focusViewerSurface();
                  }}
                  className="w-full text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {!subjectChapters.some((c) => c.chapterKey === chapter.chapterKey) && (
                    <option value={chapter.chapterKey}>{chapter.title}</option>
                  )}
                  {subjectChapters.map((ch) => (
                    <option key={ch.chapterKey} value={ch.chapterKey}>
                      {formatChapterOptionLabel(ch)}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs font-semibold text-slate-900 truncate">{chapter.title}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                In This Chapter ({siblingFiles.length})
              </p>
              {siblingFiles.map((sib) => {
                const isCurrent = sib.id === artifact.id;
                const isAudioSibling = sib.category === 'audio';
                const sibExternalUrl = sib.externalRedirectUrl || null;

                if (sibExternalUrl) {
                  return (
                    <a
                      key={sib.id}
                      href={sibExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Open ${sib.title} on official ICAI portal`}
                      className="rounded-xl border transition-colors flex items-start gap-2 p-2.5 min-w-0 bg-slate-50 text-slate-800 border-slate-200 hover:border-blue-200 hover:bg-[#EFF6FF]/60"
                    >
                      <span className="mt-0.5 shrink-0 text-[#2563EB]" aria-hidden="true">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold leading-snug line-clamp-2">
                          {sib.title}
                        </span>
                        <span className="block text-[11px] mt-0.5 text-[#2563EB] font-medium">
                          Open on ICAI
                        </span>
                      </span>
                    </a>
                  );
                }

                return (
                  <div
                    key={sib.id}
                    className={`rounded-xl border transition-colors flex items-stretch ${
                      isCurrent
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-blue-200 hover:bg-[#EFF6FF]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isAudioSibling && onPlayAudioInBackground) {
                          onPlayAudioInBackground(sib, chapter);
                        } else {
                          onSelectArtifactInWindow(sib);
                        }
                      }}
                      title={
                        isAudioSibling && onPlayAudioInBackground
                          ? `Play ${sib.title} in background`
                          : sib.title
                      }
                      className="flex-1 text-left p-2.5 flex items-start gap-2 min-w-0 cursor-pointer"
                    >
                      <span className="mt-0.5 shrink-0" aria-hidden="true">
                        {sib.category === 'slides' ? (
                          <MonitorPlay className="w-3.5 h-3.5" />
                        ) : sib.category === 'infographic' ? (
                          <BarChart3 className="w-3.5 h-3.5" />
                        ) : sib.category === 'audio' ? (
                          <Headphones className="w-3.5 h-3.5" />
                        ) : sib.category === 'video' ? (
                          <Film className="w-3.5 h-3.5" />
                        ) : sib.category === 'practice_qa' ? (
                          <ClipboardCheck className="w-3.5 h-3.5" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold leading-snug line-clamp-2">
                          {sib.title}
                        </span>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            isCurrent ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {isAudioSibling && onPlayAudioInBackground
                            ? 'Play in background'
                            : getCategoryDisplay(sib.category)}
                        </span>
                      </span>
                    </button>

                    {isAudioSibling && onQueueAudio ? (
                      <button
                        type="button"
                        onClick={() => onQueueAudio(sib, chapter)}
                        aria-label={`Add ${sib.title} to audio queue`}
                        title="Add to audio queue"
                        className="px-2 border-l border-slate-200/80 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50/70 rounded-r-xl transition-colors flex items-center cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      !standaloneMode &&
                      !isCurrent &&
                      onOpenArtifactInNewWindow && (
                        <button
                          type="button"
                          onClick={() => onOpenArtifactInNewWindow(sib)}
                          aria-label={`Open ${sib.title} in another window`}
                          title="Open in separate window"
                          className="px-2 border-l border-slate-200/80 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50/70 rounded-r-xl transition-colors flex items-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Interactive Resize Handles (desktop floating mode only) */}
      {!fillViewport && (
        <>
          <div
            aria-hidden="true"
            onPointerDown={startResize('e')}
            className="absolute top-3 right-0 bottom-4 w-1.5 cursor-ew-resize z-20"
          />
          <div
            aria-hidden="true"
            onPointerDown={startResize('w')}
            className="absolute top-3 left-0 bottom-4 w-1.5 cursor-ew-resize z-20"
          />
          <div
            aria-hidden="true"
            onPointerDown={startResize('s')}
            className="absolute left-4 right-4 bottom-0 h-1.5 cursor-ns-resize z-20"
          />
          <div
            aria-hidden="true"
            onPointerDown={startResize('sw')}
            className="absolute left-0 bottom-0 w-4 h-4 cursor-nesw-resize z-20"
          />
          <div
            data-testid="window-resize-se"
            title="Drag corner to resize window"
            onPointerDown={startResize('se')}
            className="absolute right-0 bottom-0 w-5 h-5 cursor-nwse-resize z-20 flex items-end justify-end p-1"
          >
            <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-slate-400 rounded-br-[2px]" />
          </div>
        </>
      )}
    </div>
  );
}
