import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  TOUR_DEFINITIONS,
  computePopoverPosition,
  padSpotlightRect,
  type RectBox,
  type TourPageId,
} from '../utils/guidedTour';

interface GuidedTourOverlayProps {
  pageId: TourPageId | null;
  onComplete: (pageId: TourPageId) => void;
  onSkip: (pageId: TourPageId) => void;
  onStepChange?: (pageId: TourPageId | null, stepId: string | null) => void;
}

function findVisibleTargetElement(selectors: string[]): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const selector of selectors) {
    try {
      const nodes = document.querySelectorAll<HTMLElement>(selector);
      for (const node of Array.from(nodes)) {
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          continue;
        }
        const rect = node.getBoundingClientRect();
        if (rect.width >= 4 && rect.height >= 4) {
          return node;
        }
      }
    } catch {
      // Ignore malformed selectors safely
    }
  }
  return null;
}

export function GuidedTourOverlay({
  pageId,
  onComplete,
  onSkip,
  onStepChange,
}: GuidedTourOverlayProps) {
  const maskId = useId();
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlightRect, setSpotlightRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [popoverSize, setPopoverSize] = useState({ width: 368, height: 240 });
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const scrolledStepRef = useRef<string | null>(null);

  const config = pageId ? TOUR_DEFINITIONS[pageId] : null;
  const totalSteps = config?.steps.length ?? 0;
  const currentStep = config ? config.steps[Math.min(stepIndex, Math.max(0, totalSteps - 1))] : null;

  // Reset step index whenever a new page tour starts
  useEffect(() => {
    setStepIndex(0);
    scrolledStepRef.current = null;
  }, [pageId]);

  // Notify parent whenever the active tour page or step changes (drives live Calculator / Batch demos)
  useEffect(() => {
    onStepChange?.(pageId, currentStep?.id ?? null);
  }, [pageId, currentStep?.id, onStepChange]);

  const measureCurrentTarget = useCallback(
    (allowScroll: boolean) => {
      if (!currentStep) {
        setSpotlightRect(null);
        return;
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ width: vw, height: vh });

      const targetEl = findVisibleTargetElement(currentStep.selectors);
      if (!targetEl) {
        setSpotlightRect(null);
        return;
      }

      const rawRect = targetEl.getBoundingClientRect();
      const stepKey = `${pageId}:${currentStep.id}`;

      if (allowScroll && scrolledStepRef.current !== stepKey) {
        scrolledStepRef.current = stepKey;
        const isOutOfView =
          rawRect.top < 76 ||
          rawRect.bottom > vh - 48 ||
          rawRect.left < 0 ||
          rawRect.right > vw;
        if (isOutOfView) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }
      }

      const clampedHeight = Math.min(rawRect.height, Math.max(120, vh * 0.62));
      setSpotlightRect(
        padSpotlightRect(
          {
            top: rawRect.top,
            left: rawRect.left,
            width: rawRect.width,
            height: clampedHeight,
          },
          { width: vw, height: vh },
          8,
        ),
      );
    },
    [currentStep, pageId],
  );

  // Measure target when step changes and keep it locked during scroll/resize or live sub-view tab switches
  useEffect(() => {
    if (!pageId || !currentStep) return;

    measureCurrentTarget(true);
    const settleTimerFast = window.setTimeout(() => measureCurrentTarget(true), 80);
    const settleTimerA = window.setTimeout(() => measureCurrentTarget(false), 260);
    const settleTimerB = window.setTimeout(() => measureCurrentTarget(false), 540);

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureCurrentTarget(false);
      });
    };

    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    return () => {
      window.clearTimeout(settleTimerFast);
      window.clearTimeout(settleTimerA);
      window.clearTimeout(settleTimerB);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [pageId, currentStep, measureCurrentTarget]);

  // Measure actual rendered popover card size so clamping math stays exact
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPopoverSize((prev) =>
        Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
          ? { width: Math.round(rect.width), height: Math.round(rect.height) }
          : prev,
      );
    }
  }, [pageId, stepIndex, currentStep?.id]);

  // Keyboard navigation: Escape to skip, Left/Right arrows to step through
  useEffect(() => {
    if (!pageId || !config) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onSkip(pageId);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (stepIndex >= config.steps.length - 1) {
          onComplete(pageId);
        } else {
          setStepIndex((i) => i + 1);
        }
        return;
      }
      if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        e.stopPropagation();
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [pageId, config, stepIndex, onComplete, onSkip]);

  if (!pageId || !config || !currentStep) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= totalSteps - 1;
  const progressPct = Math.round(((stepIndex + 1) / totalSteps) * 100);

  const position = computePopoverPosition(
    spotlightRect,
    viewport,
    popoverSize,
    currentStep.placement || 'bottom',
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${config.pageLabel} guided walkthrough`}
      data-testid="guided-tour-overlay"
      className="fixed inset-0 z-[1300] pointer-events-auto"
    >
      {/* Translucent SVG Scrim with Sharp Spotlight Cutout */}
      <svg
        aria-hidden="true"
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={() => onSkip(pageId)}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotlightRect && (
              <rect
                x={spotlightRect.left}
                y={spotlightRect.top}
                width={spotlightRect.width}
                height={spotlightRect.height}
                rx="12"
                ry="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.54)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* Crisp Cobalt Focus Ring around Spotlighted Target */}
      {spotlightRect && (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-xl border-2 border-[#2563EB] shadow-[0_0_0_4px_rgba(37,99,235,0.22)] transition-[transform,opacity] duration-150"
          style={{
            top: `${spotlightRect.top}px`,
            left: `${spotlightRect.left}px`,
            width: `${spotlightRect.width}px`,
            height: `${spotlightRect.height}px`,
          }}
        />
      )}

      {/* Anchored Walkthrough Popover Card */}
      <div
        ref={popoverRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: `${position.top}px`,
          left: `${position.left}px`,
        }}
        className="fixed z-[1305] w-[min(368px,calc(100vw-32px))] bg-white border border-slate-200 rounded-2xl shadow-2xl p-5 space-y-3.5 text-slate-900"
      >
        {/* Top Row: Clean Unboxed Step Counter + Close Button */}
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-mono tabular-nums text-slate-500 truncate">
            <span className="font-semibold text-[#2563EB]">
              Step {stepIndex + 1} of {totalSteps}
            </span>
            <span aria-hidden="true"> · </span>
            <span>{config.pageLabel}</span>
          </p>
          <button
            type="button"
            onClick={() => onSkip(pageId)}
            aria-label="Close walkthrough"
            className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Step Title & Concise Copy */}
        <div className="space-y-1.5">
          <h3 className="text-[15px] font-bold text-slate-900 leading-snug">
            {currentStep.title}
          </h3>
          <p className="text-[13px] text-slate-600 leading-relaxed">{currentStep.body}</p>
          {currentStep.tip && (
            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 leading-relaxed mt-2">
              {currentStep.tip}
            </p>
          )}
        </div>

        {/* Subtle Progress Track */}
        <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden" aria-hidden="true">
          <div
            className="h-full bg-[#2563EB] rounded-full transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSkip(pageId)}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1.5 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB]"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB]"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  onComplete(pageId);
                } else {
                  setStepIndex((i) => i + 1);
                }
              }}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              <span>{isLast ? 'Finish' : 'Next'}</span>
              {!isLast && <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
