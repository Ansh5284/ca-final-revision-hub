import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Headphones,
  ListMusic,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearAudioMemoryCache,
  getAllAudioBufferSnapshots,
  retryAudioTrackBuffer,
  subscribeAudioMemoryCache,
  syncAudioBufferWindow,
  type AudioBufferSnapshot,
} from '../services/audioMemoryCache';
import { isHarmlessAudioPlayError } from '../utils/audioBufferWindow';
import {
  AUDIO_PLAYBACK_SPEEDS,
  type AudioQueueState,
} from '../utils/audioQueue';

interface BackgroundAudioBarProps {
  queueState: AudioQueueState;
  onSetSpeed: (speed: number) => void;
  onNext: () => void;
  onPrev: () => void;
  onSelectIndex: (index: number) => void;
  onRemoveItem: (artifactId: string) => void;
  onReorderItem: (fromIndex: number, toIndex: number) => void;
  onClearAll: () => void;
}

function parseTimestampToSeconds(label: string): number {
  const parts = label.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function BackgroundAudioBar({
  queueState,
  onSetSpeed,
  onNext,
  onPrev,
  onSelectIndex,
  onRemoveItem,
  onReorderItem,
  onClearAll,
}: BackgroundAudioBarProps) {
  const { items, currentIndex, speed } = queueState;
  const currentItem = currentIndex >= 0 && currentIndex < items.length ? items[currentIndex] : null;
  const artifact = currentItem?.artifact || null;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const decodeRetryAttemptedRef = useRef<Set<string>>(new Set());

  const [bufferSnapshots, setBufferSnapshots] = useState<Record<string, AudioBufferSnapshot>>(() =>
    getAllAudioBufferSnapshots(),
  );
  const [forcedFallbackTrackId, setForcedFallbackTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);

  const isLiveDriveAudio = Boolean(artifact?.drivePreviewUrl);
  const demoTotalSec = useMemo(() => {
    const raw = artifact?.demoContent?.durationLabel || '08:30';
    return Math.max(60, parseTimestampToSeconds(raw));
  }, [artifact?.demoContent?.durationLabel]);

  // Subscribe to the in-memory audio Blob cache manager
  useEffect(() => {
    setBufferSnapshots(getAllAudioBufferSnapshots());
    return subscribeAudioMemoryCache(() => {
      setBufferSnapshots(getAllAudioBufferSnapshots());
    });
  }, []);

  // Keep the sliding memory window strictly synced to [-1 .. +4] around currentIndex
  useEffect(() => {
    syncAudioBufferWindow(
      items.map((entry) => entry.artifact),
      currentIndex,
    );
  }, [items, currentIndex]);

  const activeBuffer = artifact ? bufferSnapshots[artifact.id] || null : null;
  const audioSrc =
    isLiveDriveAudio && activeBuffer?.status === 'ready' ? activeBuffer.objectUrl : null;
  const isLoadingStream =
    isLiveDriveAudio &&
    forcedFallbackTrackId !== artifact?.id &&
    (!activeBuffer || activeBuffer.status === 'loading');
  const useIframeFallback =
    isLiveDriveAudio &&
    Boolean(artifact) &&
    (forcedFallbackTrackId === artifact!.id || activeBuffer?.status === 'error');

  // Reset timeline counters when switching tracks
  useEffect(() => {
    setCurrentSec(0);
    setForcedFallbackTrackId(null);

    if (!artifact) {
      setIsPlaying(false);
      setDurationSec(0);
      return;
    }

    if (!artifact.drivePreviewUrl) {
      setDurationSec(demoTotalSec);
      setIsPlaying(true);
      return;
    }

    setDurationSec(0);
    setIsPlaying(false);
  }, [artifact?.id, artifact?.drivePreviewUrl, demoTotalSec]);

  // Auto-play newly buffered local Blob audio immediately at the active speed (default 1.5x)
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioSrc || useIframeFallback) return;

    el.playbackRate = speed;
    if ('preservesPitch' in el) {
      el.preservesPitch = true;
    }

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        // Never switch to Drive iframe on autoplay policy or track-switch AbortError
        if (isHarmlessAudioPlayError(err)) {
          setIsPlaying(false);
          return;
        }
        setIsPlaying(false);
      });
    }
  }, [audioSrc, useIframeFallback]);

  // Keep playbackRate locked whenever user switches 1x / 1.25x / 1.5x / 1.75x / 2x
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = speed;
    if ('preservesPitch' in el) {
      el.preservesPitch = true;
    }
  }, [speed]);

  // Simulated background progression for demo audio tracks
  useEffect(() => {
    if (!artifact || isLiveDriveAudio || !isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        const next = prev + speed;
        if (next >= demoTotalSec) {
          if (currentIndex < items.length - 1) {
            onNext();
          } else {
            setIsPlaying(false);
          }
          return demoTotalSec;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [artifact, isLiveDriveAudio, isPlaying, speed, demoTotalSec, currentIndex, items.length, onNext]);

  // Wire OS / laptop media keys (Media Session API) for smooth background playback
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !artifact || !currentItem) {
      return;
    }

    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: artifact.title,
          artist: currentItem.chapterTitle,
          album: 'CA Final Revision Hub',
        });
      }

      navigator.mediaSession.setActionHandler('play', () => {
        const el = audioRef.current;
        if (el && el.paused) {
          el.playbackRate = speed;
          void el.play().catch(() => {});
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        audioRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        currentIndex > 0 ? () => onPrev() : null,
      );
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        currentIndex < items.length - 1 ? () => onNext() : null,
      );
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        const el = audioRef.current;
        if (el) {
          el.currentTime = Math.max(0, el.currentTime - 15);
          setCurrentSec(el.currentTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        const el = audioRef.current;
        if (el) {
          const maxVal = Number.isFinite(el.duration) ? el.duration : el.currentTime + 15;
          el.currentTime = Math.min(maxVal, el.currentTime + 15);
          setCurrentSec(el.currentTime);
        }
      });
    } catch {
      // Ignore unsupported Media Session action handlers
    }
  }, [artifact, currentItem, currentIndex, items.length, onNext, onPrev, speed]);

  if (!artifact || !currentItem) return null;

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < items.length - 1;
  const effectiveDuration = isLiveDriveAudio ? durationSec : demoTotalSec;

  const handleTogglePlay = () => {
    if (!isLiveDriveAudio) {
      if (currentSec >= demoTotalSec) setCurrentSec(0);
      setIsPlaying((p) => !p);
      return;
    }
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

  const handleSeekBy = (delta: number) => {
    if (!isLiveDriveAudio) {
      setCurrentSec((s) => Math.min(demoTotalSec, Math.max(0, s + delta)));
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    const maxVal = effectiveDuration || el.duration || 0;
    const next = Math.min(Math.max(0, el.currentTime + delta), maxVal || el.currentTime + delta);
    el.currentTime = next;
    setCurrentSec(next);
  };

  const handleSeekTo = (nextSec: number) => {
    if (!isLiveDriveAudio) {
      setCurrentSec(nextSec);
      return;
    }
    if (audioRef.current) {
      audioRef.current.currentTime = nextSec;
    }
    setCurrentSec(nextSec);
  };

  const handleAudioElementError = () => {
    if (!artifact) return;
    // Try one fresh re-download into memory before ever falling back to Drive iframe
    if (!decodeRetryAttemptedRef.current.has(artifact.id)) {
      decodeRetryAttemptedRef.current.add(artifact.id);
      retryAudioTrackBuffer(artifact, true);
      return;
    }
    setForcedFallbackTrackId(artifact.id);
  };

  const handleRetryNativePlayer = () => {
    if (!artifact) return;
    decodeRetryAttemptedRef.current.delete(artifact.id);
    setForcedFallbackTrackId(null);
    retryAudioTrackBuffer(artifact, true);
  };

  const handleClearQueue = () => {
    setQueueDrawerOpen(false);
    clearAudioMemoryCache();
    onClearAll();
  };

  const loadingStatusLabel =
    isLoadingStream && activeBuffer?.progress !== null && activeBuffer?.progress !== undefined
      ? `Buffering in memory · ${activeBuffer.progress}%`
      : isLoadingStream
        ? 'Loading audio into memory…'
        : `${currentItem.chapterTitle} · Track ${currentIndex + 1}/${items.length}`;

  return (
    <div
      role="region"
      aria-label="Background audio revision player"
      data-testid="background-audio-bar"
      className="fixed bottom-0 inset-x-0 z-[920] bg-white/97 backdrop-blur-md border-t border-slate-200 shadow-[0_-6px_24px_rgba(15,23,42,0.08)]"
    >
      {/* Hidden native HTML5 audio element backed by local in-memory Blob URL */}
      {isLiveDriveAudio && audioSrc && !useIframeFallback && (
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
          onCanPlay={(e) => {
            const el = e.currentTarget;
            if (el.playbackRate !== speed) {
              el.playbackRate = speed;
            }
          }}
          onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
          onPlay={(e) => {
            const el = e.currentTarget;
            if (el.playbackRate !== speed) {
              el.playbackRate = speed;
            }
            setIsPlaying(true);
          }}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            if (currentIndex < items.length - 1) {
              onNext();
            } else {
              setIsPlaying(false);
            }
          }}
          onError={handleAudioElementError}
          className="hidden"
        />
      )}

      {/* Upward Queue Drawer */}
      {queueDrawerOpen && (
        <div
          role="dialog"
          aria-label="Audio revision queue"
          className="absolute bottom-full right-3 sm:right-6 mb-2 w-[calc(100vw-1.5rem)] sm:w-96 max-h-80 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        >
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              <p className="text-xs font-bold text-slate-900 truncate">
                Audio Queue ({items.length})
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleClearQueue}
                className="text-[11px] font-medium text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(false)}
                aria-label="Close audio queue"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="overflow-y-auto divide-y divide-slate-100">
            {items.map((item, idx) => {
              const isCurrent = idx === currentIndex;
              const snap = item.artifact.drivePreviewUrl
                ? bufferSnapshots[item.artifact.id] || null
                : null;
              const bufferLabel = !item.artifact.drivePreviewUrl
                ? null
                : snap?.status === 'ready'
                  ? 'In memory'
                  : snap?.status === 'loading'
                    ? snap.progress !== null
                      ? `Buffering ${snap.progress}%`
                      : 'Buffering…'
                    : snap?.status === 'error'
                      ? 'Retry needed'
                      : null;

              return (
                <div
                  key={item.artifact.id}
                  className={`px-3.5 py-2.5 flex items-center gap-2 ${
                    isCurrent ? 'bg-[#EFF6FF]/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectIndex(idx)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer"
                  >
                    <span
                      className={`font-mono text-[11px] w-5 text-center shrink-0 ${
                        isCurrent ? 'text-[#2563EB] font-bold' : 'text-slate-400'
                      }`}
                    >
                      {isCurrent ? '▶' : idx + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-xs font-semibold truncate ${
                          isCurrent ? 'text-[#1D4ED8]' : 'text-slate-800'
                        }`}
                      >
                        {item.artifact.title}
                      </span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {item.chapterTitle}
                        {bufferLabel && (
                          <>
                            {' · '}
                            <span
                              className={
                                snap?.status === 'ready'
                                  ? 'text-emerald-700 font-medium'
                                  : snap?.status === 'loading'
                                    ? 'text-[#2563EB] font-mono tabular-nums'
                                    : 'text-rose-600 font-medium'
                              }
                            >
                              {bufferLabel}
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderItem(idx, idx - 1)}
                      aria-label={`Move ${item.artifact.title} up in queue`}
                      className="p-1 rounded text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => onReorderItem(idx, idx + 1)}
                      aria-label={`Move ${item.artifact.title} down in queue`}
                      className="p-1 rounded text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.artifact.id)}
                      aria-label={`Remove ${item.artifact.title} from queue`}
                      className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Drive iframe fallback strip only if full in-memory fetch retries fail */}
      {useIframeFallback && artifact.drivePreviewUrl ? (
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-col sm:flex-row items-center gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Headphones className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{artifact.title}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {currentItem.chapterTitle} · Drive Stream Fallback
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-80 h-12 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 shrink-0">
            <iframe
              title={artifact.title}
              src={artifact.drivePreviewUrl}
              className="w-full h-full border-0"
              allow="autoplay"
              sandbox="allow-scripts allow-same-origin"
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRetryNativePlayer}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EFF6FF] border border-blue-200 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry Native Player
            </button>
            <button
              type="button"
              onClick={() => setQueueDrawerOpen((o) => !o)}
              aria-label="Toggle audio queue"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ListMusic className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">{items.length}</span>
            </button>
            <button
              type="button"
              onClick={handleClearQueue}
              aria-label="Stop and close audio player"
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-col gap-1.5">
          {/* Top thin seek bar on mobile; inline row on desktop */}
          <div className="flex items-center justify-between gap-3">
            {/* Left: Track Info */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1 lg:max-w-xs">
              <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p
                  title={artifact.title}
                  className="text-xs sm:text-[13px] font-bold text-slate-900 truncate leading-tight"
                >
                  {artifact.title}
                </p>
                <p
                  className={`text-[11px] truncate leading-tight mt-0.5 ${
                    isLoadingStream
                      ? 'text-[#2563EB] font-mono tabular-nums font-medium'
                      : 'text-slate-500'
                  }`}
                >
                  {loadingStatusLabel}
                </p>
              </div>
            </div>

            {/* Center: Transport + Scrubber */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 lg:flex-1 lg:justify-center">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={onPrev}
                aria-label="Previous queued audio"
                className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <SkipBack className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(-15)}
                aria-label="Rewind 15 seconds"
                className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={isLoadingStream}
                onClick={handleTogglePlay}
                aria-label={
                  isLoadingStream
                    ? 'Loading audio into memory'
                    : isPlaying
                      ? 'Pause background audio'
                      : 'Play background audio'
                }
                className="w-9 h-9 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center transition-colors disabled:opacity-75 cursor-pointer shrink-0 shadow-xs"
              >
                {isLoadingStream ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(15)}
                aria-label="Forward 15 seconds"
                className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={!hasNext}
                onClick={onNext}
                aria-label="Next queued audio"
                className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" aria-hidden="true" />
              </button>

              {/* Desktop timeline scrubber */}
              <div className="hidden lg:flex items-center gap-2 ml-2 w-56 xl:w-72">
                <span className="font-mono text-[11px] tabular-nums text-slate-500 w-10 text-right">
                  {formatClock(currentSec)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.floor(effectiveDuration))}
                  value={Math.floor(currentSec)}
                  disabled={!effectiveDuration}
                  onChange={(e) => handleSeekTo(Number(e.target.value))}
                  aria-label="Seek background audio"
                  className="flex-1 accent-[#2563EB] cursor-pointer h-1.5"
                />
                <span className="font-mono text-[11px] tabular-nums text-slate-500 w-10">
                  {effectiveDuration ? formatClock(effectiveDuration) : '--:--'}
                </span>
              </div>
            </div>

            {/* Right: Speed Selector (Default 1.5x) + Queue + Close */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Desktop inline speed buttons */}
              <div
                role="group"
                aria-label="Audio playback speed"
                className="hidden md:inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
              >
                {AUDIO_PLAYBACK_SPEEDS.map((rate) => {
                  const active = speed === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => onSetSpeed(rate)}
                      aria-pressed={active}
                      aria-label={`Set audio speed to ${rate}x`}
                      className={`px-1.5 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                      }`}
                    >
                      {rate}x
                    </button>
                  );
                })}
              </div>

              {/* Compact mobile speed cycle button */}
              <button
                type="button"
                onClick={() => {
                  const idx = AUDIO_PLAYBACK_SPEEDS.indexOf(
                    speed as (typeof AUDIO_PLAYBACK_SPEEDS)[number],
                  );
                  const nextSpeed =
                    AUDIO_PLAYBACK_SPEEDS[(idx + 1) % AUDIO_PLAYBACK_SPEEDS.length];
                  onSetSpeed(nextSpeed);
                }}
                aria-label={`Change playback speed (currently ${speed}x)`}
                className="md:hidden px-2 py-1.5 rounded-lg border border-blue-200 bg-[#EFF6FF] text-[#2563EB] font-mono text-[11px] font-bold cursor-pointer"
              >
                {speed}x
              </button>

              <button
                type="button"
                onClick={() => setQueueDrawerOpen((o) => !o)}
                aria-expanded={queueDrawerOpen}
                aria-label={`Audio queue (${items.length} tracks)`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  queueDrawerOpen
                    ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Queue</span>
                <span className="font-mono tabular-nums text-[11px]">{items.length}</span>
              </button>

              <button
                type="button"
                onClick={handleClearQueue}
                aria-label="Close background audio player"
                title="Close background audio player"
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Mobile/tablet scrubber row */}
          <div className="flex lg:hidden items-center gap-2">
            <span className="font-mono text-[10px] tabular-nums text-slate-500 w-9">
              {formatClock(currentSec)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(effectiveDuration))}
              value={Math.floor(currentSec)}
              disabled={!effectiveDuration}
              onChange={(e) => handleSeekTo(Number(e.target.value))}
              aria-label="Seek background audio timeline"
              className="flex-1 accent-[#2563EB] cursor-pointer h-1"
            />
            <span className="font-mono text-[10px] tabular-nums text-slate-500 w-9 text-right">
              {effectiveDuration ? formatClock(effectiveDuration) : '--:--'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
