import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Calculator,
  CornerDownLeft,
  Delete,
  GripHorizontal,
  HelpCircle,
  Minimize2,
  Maximize2,
  Percent,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeCVF,
  computeEAR,
  computeFVAF,
  computePVAF,
  computePVF,
  evaluateMathExpression,
  formatExamNumber,
  generatePVFSchedule,
  sanitizeVariableName,
  type CashFlowTiming,
  type SavedCalculationVariable,
} from '../utils/descriptiveCalc';

interface FloatingCalculatorWidgetProps {
  isOpen: boolean;
  onClose: () => void;
  savedVars: SavedCalculationVariable[];
  onSaveVariable: (variable: SavedCalculationVariable) => void;
  onDeleteVariable: (id: string) => void;
  onInsertValue: (text: string) => void;
  onInsertScheduleTable: (rows: string[][]) => void;
  activeTourStepId?: string | null;
  onStartCalculatorTour?: () => void;
}

type CalcTab = 'calc' | 'formulae' | 'vars';
type FormulaMode = 'PVF' | 'PVAF' | 'CVF' | 'FVAF' | 'EAR' | 'SCHEDULE';

const MIN_WIDTH = 310;
const MAX_WIDTH = 520;
const MIN_HEIGHT = 380;
const MAX_HEIGHT = 660;

/**
 * Maps physical keyboard + Numpad events to calculator actions.
 * Supports Numpad0-9, NumpadAdd, NumpadSubtract, NumpadMultiply, NumpadDivide,
 * NumpadDecimal, NumpadEnter, top-row digits, Backspace, Delete/Escape.
 */
function mapKeyboardEventToCalcToken(e: KeyboardEvent): string | 'EVAL' | 'BACKSPACE' | 'CLEAR' | null {
  switch (e.code) {
    case 'Numpad0': return '0';
    case 'Numpad1': return '1';
    case 'Numpad2': return '2';
    case 'Numpad3': return '3';
    case 'Numpad4': return '4';
    case 'Numpad5': return '5';
    case 'Numpad6': return '6';
    case 'Numpad7': return '7';
    case 'Numpad8': return '8';
    case 'Numpad9': return '9';
    case 'NumpadDecimal': return '.';
    case 'NumpadAdd': return '+';
    case 'NumpadSubtract': return '-';
    case 'NumpadMultiply': return '*';
    case 'NumpadDivide': return '/';
    case 'NumpadEnter': return 'EVAL';
    default:
      break;
  }

  if (e.key === 'Enter' || e.key === '=') return 'EVAL';
  if (e.key === 'Backspace') return 'BACKSPACE';
  if (e.key === 'Escape' || e.key === 'Delete') return 'CLEAR';
  if (/^[0-9.+\-*/^()%]$/.test(e.key)) return e.key;
  return null;
}

export const FloatingCalculatorWidget: React.FC<FloatingCalculatorWidgetProps> = ({
  isOpen,
  onClose,
  savedVars,
  onSaveVariable,
  onDeleteVariable,
  onInsertValue,
  onInsertScheduleTable,
  activeTourStepId = null,
  onStartCalculatorTour,
}) => {
  const [activeTab, setActiveTab] = useState<CalcTab>('calc');
  const [minimized, setMinimized] = useState(false);

  // Floating position & resizable size
  const [rect, setRect] = useState(() => ({
    x: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 380) : 860,
    y: 92,
    width: 348,
    height: 468,
  }));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const exprInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Standard calculator state
  const [expression, setExpression] = useState('');
  const [resultValue, setResultValue] = useState<number | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saveVarName, setSaveVarName] = useState('');
  const [saveVarUnit, setSaveVarUnit] = useState('₹ lakhs');
  const [savePendingVal, setSavePendingVal] = useState<{ val: number; note: string } | null>(null);
  const tourSnapshotRef = useRef<{
    activeTab: CalcTab;
    expression: string;
    resultValue: number | null;
    savePromptOpen: boolean;
    saveVarName: string;
    saveVarUnit: string;
    savePendingVal: { val: number; note: string } | null;
  } | null>(null);

  // Financial formulae state
  const [formulaMode, setFormulaMode] = useState<FormulaMode>('PVAF');
  const [rateStr, setRateStr] = useState('10');
  const [periodsStr, setPeriodsStr] = useState('5');
  const [amountStr, setAmountStr] = useState('100');
  const [timing, setTiming] = useState<CashFlowTiming>('end');
  const [compoundingFreq, setCompoundingFreq] = useState('4');

  const varMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const v of savedVars) {
      map[v.name] = v.value;
    }
    return map;
  }, [savedVars]);

  // Focus calculator immediately when opened so Numpad works out-of-the-box
  useEffect(() => {
    if (isOpen && !minimized && activeTab === 'calc') {
      requestAnimationFrame(() => {
        exprInputRef.current?.focus();
      });
    }
  }, [isOpen, minimized, activeTab]);

  // Keep inside viewport on window resize
  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => {
      setRect((prev) => ({
        ...prev,
        x: Math.max(8, Math.min(prev.x, window.innerWidth - prev.width - 8)),
        y: Math.max(8, Math.min(prev.y, window.innerHeight - 60)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen]);

  // Drag / resize pointer listeners
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      if (ds.kind === 'move') {
        const nextX = Math.max(8, Math.min(window.innerWidth - ds.origW - 8, ds.origX + dx));
        const nextY = Math.max(8, Math.min(window.innerHeight - 54, ds.origY + dy));
        setRect((prev) => ({ ...prev, x: nextX, y: nextY }));
      } else {
        const nextW = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, ds.origW + dx));
        const nextH = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, ds.origH + dy));
        setRect((prev) => ({ ...prev, width: nextW, height: nextH }));
      }
    };
    const onPointerUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const evaluateCurrentExpression = useCallback(() => {
    if (!expression.trim()) return;
    try {
      const val = evaluateMathExpression(expression, varMap);
      setResultValue(val);
      setCalcError(null);
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Invalid expression');
    }
  }, [expression, varMap]);

  const appendToken = useCallback((token: string) => {
    setCalcError(null);
    setExpression((prev) => prev + token);
  }, []);

  const handleClear = useCallback(() => {
    setExpression('');
    setResultValue(null);
    setCalcError(null);
  }, []);

  const handleBackspace = useCallback(() => {
    setCalcError(null);
    setExpression((prev) => prev.slice(0, -1));
  }, []);

  // Global physical keyboard & Numpad capture whenever calculator is open & focused (or no external input is focused)
  useEffect(() => {
    if (!isOpen || minimized || activeTab !== 'calc' || savePromptOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const insideCalc = Boolean(active && containerRef.current?.contains(active));
      const insideExternalEditable = Boolean(
        active &&
          !insideCalc &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT' ||
            active.isContentEditable),
      );

      // Never steal typing from the answer canvas or another form input!
      if (insideExternalEditable) return;

      // If focus is inside the calc expression input, let normal letter/digit editing work natively,
      // but explicitly intercept Numpad keys & Enter/Escape so Numpad works 100% reliably across all OSes/browsers!
      const isNumpadKey = e.code.startsWith('Numpad');
      if (active === exprInputRef.current) {
        if (e.code === 'NumpadEnter' || e.key === 'Enter' || e.key === '=') {
          e.preventDefault();
          evaluateCurrentExpression();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          handleClear();
          return;
        }
        if (isNumpadKey) {
          const tok = mapKeyboardEventToCalcToken(e);
          if (tok && tok !== 'EVAL' && tok !== 'BACKSPACE' && tok !== 'CLEAR') {
            e.preventDefault();
            appendToken(tok);
          }
          return;
        }
        return;
      }

      // Focus is inside calculator shell (e.g. a button) or on body -> route Numpad & math keys directly!
      const mapped = mapKeyboardEventToCalcToken(e);
      if (!mapped) return;
      e.preventDefault();
      if (mapped === 'EVAL') {
        evaluateCurrentExpression();
      } else if (mapped === 'BACKSPACE') {
        handleBackspace();
      } else if (mapped === 'CLEAR') {
        handleClear();
      } else {
        appendToken(mapped);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isOpen,
    minimized,
    activeTab,
    savePromptOpen,
    evaluateCurrentExpression,
    appendToken,
    handleBackspace,
    handleClear,
  ]);

  const formulaResult = useMemo(() => {
    try {
      const rate = Number(rateStr);
      const periods = Number(periodsStr);
      const amt = amountStr.trim() ? evaluateMathExpression(amountStr, varMap) : null;

      if (formulaMode === 'EAR') {
        const ear = computeEAR({
          nominalRatePercent: rate,
          compoundingPerYear: Number(compoundingFreq),
        });
        return {
          kind: 'ear' as const,
          display: `${ear.earPercent}%`,
          numeric: ear.earPercent,
          note: ear.formulaNote,
          factor: null,
        };
      }
      if (formulaMode === 'SCHEDULE') {
        const rows = generatePVFSchedule({
          ratePercent: rate,
          periods,
          timing,
          annualCashFlow: amt,
        });
        const totalPv = rows.reduce((sum, r) => sum + (r.presentValue || 0), 0);
        return {
          kind: 'schedule' as const,
          rows,
          numeric: Number(totalPv.toFixed(2)),
          display: amt !== null ? formatExamNumber(totalPv, 2) : `${rows.length} yrs`,
          note: `PVF Schedule (${rate}%, ${rows.length}y, ${timing === 'start' ? 'Yr Start' : 'Yr End'})`,
        };
      }

      const fn =
        formulaMode === 'PVF'
          ? computePVF
          : formulaMode === 'PVAF'
            ? computePVAF
            : formulaMode === 'CVF'
              ? computeCVF
              : computeFVAF;
      const res = fn({ ratePercent: rate, periods, amount: amt, timing });
      return {
        kind: 'factor' as const,
        factor: res.factor,
        computedAmount: res.computedAmount,
        numeric: res.displayValue,
        display: formatExamNumber(res.displayValue, res.computedAmount !== null ? 2 : 4),
        note: res.formulaNote,
      };
    } catch (err) {
      return {
        kind: 'error' as const,
        error: err instanceof Error ? err.message : 'Enter valid inputs',
      };
    }
  }, [formulaMode, rateStr, periodsStr, amountStr, timing, compoundingFreq, varMap]);

  const openSaveDialog = (val: number, note: string) => {
    setSavePendingVal({ val, note });
    setSaveVarName('');
    setSavePromptOpen(true);
  };

  const commitSaveVariable = () => {
    if (!savePendingVal) return;
    const cleanName = sanitizeVariableName(saveVarName || `Calc_${savedVars.length + 1}`);
    if (!cleanName) return;
    onSaveVariable({
      id: `var_${Date.now()}`,
      name: cleanName,
      value: savePendingVal.val,
      unit: saveVarUnit.trim(),
      formulaNote: savePendingVal.note,
      createdAt: new Date().toISOString(),
    });
    setSavePromptOpen(false);
    setSavePendingVal(null);
    setSaveVarName('');
  };

  // Drive live non-destructive sample calculation & tab previews during the Calculator tour
  useEffect(() => {
    const isCalcTour = Boolean(isOpen && activeTourStepId && activeTourStepId.startsWith('calc-'));

    if (!isCalcTour) {
      const snap = tourSnapshotRef.current;
      if (snap) {
        tourSnapshotRef.current = null;
        setActiveTab(snap.activeTab);
        setExpression(snap.expression);
        setResultValue(snap.resultValue);
        setSavePromptOpen(snap.savePromptOpen);
        setSaveVarName(snap.saveVarName);
        setSaveVarUnit(snap.saveVarUnit);
        setSavePendingVal(snap.savePendingVal);
      }
      return;
    }

    if (!tourSnapshotRef.current) {
      tourSnapshotRef.current = {
        activeTab,
        expression,
        resultValue,
        savePromptOpen,
        saveVarName,
        saveVarUnit,
        savePendingVal,
      };
    }

    setMinimized(false);
    setCalcError(null);

    const hasUserWork = Boolean(tourSnapshotRef.current.expression.trim());
    const demoExpr = hasUserWork ? tourSnapshotRef.current.expression : '125000 * 0.12';
    const demoResult =
      hasUserWork && tourSnapshotRef.current.resultValue !== null
        ? tourSnapshotRef.current.resultValue
        : 15000;

    if (activeTourStepId === 'calc-live-demo' || activeTourStepId === 'calc-insert-result') {
      setActiveTab('calc');
      setExpression(demoExpr);
      setResultValue(demoResult);
      setSavePromptOpen(false);
      setSavePendingVal(null);
    } else if (activeTourStepId === 'calc-save-var') {
      setActiveTab('calc');
      setExpression(demoExpr);
      setResultValue(demoResult);
      setSavePendingVal({ val: demoResult, note: demoExpr });
      setSaveVarName('Lease_Int');
      setSaveVarUnit('₹');
      setSavePromptOpen(true);
    } else if (activeTourStepId === 'calc-formulae') {
      setSavePromptOpen(false);
      setSavePendingVal(null);
      setActiveTab('formulae');
    } else if (activeTourStepId === 'calc-saved-vars') {
      setSavePromptOpen(false);
      setSavePendingVal(null);
      setActiveTab('vars');
    }
    // Intentionally sync strictly on tour step / open transitions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTourStepId]);

  if (!isOpen) return null;

  const keypadRows = [
    ['7', '8', '9', '/'],
    ['4', '5', '6', '*'],
    ['1', '2', '3', '-'],
    ['0', '.', '%', '+'],
  ];

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Exam Calculator and Saved Variables"
      data-testid="floating-calculator"
      data-tour="calc-shell"
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${minimized ? 260 : rect.width}px`,
        height: minimized ? 'auto' : `${rect.height}px`,
      }}
      className="fixed z-50 flex flex-col bg-white border border-slate-300 rounded-xl shadow-2xl overflow-hidden select-none"
    >
      {/* Draggable Header Bar */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          dragStateRef.current = {
            kind: 'move',
            startX: e.clientX,
            startY: e.clientY,
            origX: rect.x,
            origY: rect.y,
            origW: rect.width,
            origH: rect.height,
          };
        }}
        className="flex items-center justify-between px-3 py-2 bg-slate-900 text-white cursor-move shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <Calculator className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold truncate">Calculator</span>
          {resultValue !== null && minimized && (
            <span className="text-xs font-mono tabular-nums text-sky-300 ml-1">
              = {formatExamNumber(resultValue, 4)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onStartCalculatorTour && (
            <button
              type="button"
              aria-label="Replay calculator tour"
              title="Calculator walkthrough"
              onClick={onStartCalculatorTour}
              className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label={minimized ? 'Expand calculator' : 'Minimize calculator'}
            onClick={() => setMinimized((m) => !m)}
            className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
          >
            {minimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            aria-label="Close calculator"
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Compact Tab Bar */}
          <div
            data-tour="calc-tabs"
            className="flex items-center gap-1 p-1.5 bg-slate-100 border-b border-slate-200 shrink-0"
          >
            <button
              type="button"
              onClick={() => setActiveTab('calc')}
              className={`flex-1 py-1 px-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'calc'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Calc
            </button>
            <button
              type="button"
              data-tour="calc-tab-formulae"
              onClick={() => setActiveTab('formulae')}
              className={`flex-1 py-1 px-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'formulae'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              PVF / Formulae
            </button>
            <button
              type="button"
              data-tour="calc-tab-vars"
              onClick={() => setActiveTab('vars')}
              className={`flex-1 py-1 px-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'vars'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Saved ({savedVars.length})
            </button>
          </div>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5 select-text">
            {activeTab === 'calc' && (
              <>
                <div
                  data-tour="calc-display"
                  className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1"
                >
                  <input
                    ref={exprInputRef}
                    type="text"
                    aria-label="Calculator expression"
                    value={expression}
                    onChange={(e) => {
                      setCalcError(null);
                      setExpression(e.target.value);
                    }}
                    placeholder="Type with Numpad or click keys..."
                    className="w-full bg-transparent text-right font-mono text-sm text-slate-800 outline-none placeholder:text-slate-400"
                  />
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/70">
                    <span className="text-[11px] text-slate-400">Numpad ready</span>
                    <span
                      data-testid="calc-result-display"
                      className="font-mono tabular-nums text-lg font-bold text-slate-900"
                    >
                      {resultValue !== null ? formatExamNumber(resultValue, 4) : '0'}
                    </span>
                  </div>
                  {calcError && <p className="text-[11px] text-rose-600 text-right">{calcError}</p>}
                </div>

                {/* Quick Saved Variable Chips for Formula Reuse */}
                {savedVars.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {savedVars.slice(0, 6).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        title={`${v.name} = ${formatExamNumber(v.value, 4)} ${v.unit}`}
                        onClick={() => appendToken(v.name)}
                        className="px-2 py-0.5 text-[11px] font-mono bg-slate-100 hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 rounded cursor-pointer"
                      >
                        {v.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* Keypad */}
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={handleClear}
                    className="py-2 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    C
                  </button>
                  <button
                    type="button"
                    onClick={() => appendToken('(')}
                    className="py-2 text-xs font-mono font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    (
                  </button>
                  <button
                    type="button"
                    onClick={() => appendToken(')')}
                    className="py-2 text-xs font-mono font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    )
                  </button>
                  <button
                    type="button"
                    aria-label="Backspace"
                    onClick={handleBackspace}
                    className="py-2 flex items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Delete className="w-3.5 h-3.5" />
                  </button>

                  {keypadRows.flat().map((key) => {
                    const isOp = ['/', '*', '-', '+'].includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => appendToken(key)}
                        className={`py-2 text-sm font-mono font-semibold rounded-lg transition-colors cursor-pointer ${
                          isOp
                            ? 'bg-sky-50 text-sky-800 hover:bg-sky-100'
                            : 'bg-slate-50 text-slate-900 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {key === '*' ? '×' : key === '/' ? '÷' : key}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => appendToken('^')}
                    className="py-2 text-xs font-mono font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    xʸ
                  </button>
                  <button
                    type="button"
                    onClick={() => appendToken('sqrt(')}
                    className="py-2 text-xs font-mono font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    √x
                  </button>
                  <button
                    type="button"
                    onClick={evaluateCurrentExpression}
                    className="col-span-2 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    Evaluate (=)
                  </button>
                </div>

                {/* Result Actions */}
                {resultValue !== null && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      data-tour="calc-insert-btn"
                      onClick={() => onInsertValue(formatExamNumber(resultValue, 2))}
                      className="flex-1 py-1.5 px-2.5 text-xs font-medium bg-sky-600 text-white hover:bg-sky-700 rounded-lg cursor-pointer"
                    >
                      Insert {formatExamNumber(resultValue, 2)}
                    </button>
                    <button
                      type="button"
                      data-tour="calc-save-var-btn"
                      onClick={() => openSaveDialog(resultValue, expression || 'Calculation')}
                      className="py-1.5 px-2.5 text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200 rounded-lg flex items-center gap-1 cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Save Var
                    </button>
                  </div>
                )}
              </>
            )}

            {activeTab === 'formulae' && (
              <div data-tour="calc-formulae-panel" className="space-y-2.5">
                <div className="grid grid-cols-3 gap-1">
                  {(['PVF', 'PVAF', 'CVF', 'FVAF', 'EAR', 'SCHEDULE'] as FormulaMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setFormulaMode(m)}
                      className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                        formulaMode === m
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {m === 'SCHEDULE' ? 'PVF Table' : m}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
                      <Percent className="w-3 h-3" /> Rate (% p.a.)
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      value={rateStr}
                      onChange={(e) => setRateStr(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                    />
                  </label>

                  {formulaMode === 'EAR' ? (
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-slate-600">Compounding</span>
                      <select
                        value={compoundingFreq}
                        onChange={(e) => setCompoundingFreq(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="2">Semi-annual (2×)</option>
                        <option value="4">Quarterly (4×)</option>
                        <option value="12">Monthly (12×)</option>
                        <option value="365">Daily (365×)</option>
                        <option value="0">Continuous</option>
                      </select>
                    </label>
                  ) : (
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-slate-600">Years (n)</span>
                      <input
                        type="number"
                        min="0"
                        max="50"
                        value={periodsStr}
                        onChange={(e) => setPeriodsStr(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                      />
                    </label>
                  )}
                </div>

                {formulaMode !== 'EAR' && (
                  <>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-600">
                          Amount / Cash Flow (or Saved Var)
                        </span>
                        {savedVars.length > 0 && (
                          <select
                            aria-label="Use saved variable as amount"
                            value=""
                            onChange={(e) => {
                              if (e.target.value) setAmountStr(e.target.value);
                            }}
                            className="text-[11px] text-sky-700 bg-transparent outline-none cursor-pointer"
                          >
                            <option value="">Use Saved Var...</option>
                            {savedVars.map((v) => (
                              <option key={v.id} value={v.name}>
                                {v.name} ({formatExamNumber(v.value, 2)})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <input
                        type="text"
                        value={amountStr}
                        onChange={(e) => setAmountStr(e.target.value)}
                        placeholder="Optional (leave blank for factor only)"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                      />
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setTiming('end')}
                        className={`flex-1 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          timing === 'end' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        At Year End
                      </button>
                      <button
                        type="button"
                        onClick={() => setTiming('start')}
                        className={`flex-1 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          timing === 'start' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        At Year Start
                      </button>
                    </div>
                  </>
                )}

                {/* Formula Output Box */}
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  {formulaResult.kind === 'error' ? (
                    <p className="text-xs text-rose-600">{formulaResult.error}</p>
                  ) : formulaResult.kind === 'schedule' ? (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">{formulaResult.note}</span>
                        <span className="font-mono font-bold text-slate-900">
                          Sum: {formulaResult.display}
                        </span>
                      </div>
                      <div className="max-h-28 overflow-y-auto text-[11px] font-mono border border-slate-200 rounded bg-white">
                        {formulaResult.rows.map((r) => (
                          <div
                            key={r.year}
                            className="flex items-center justify-between px-2 py-1 border-b border-slate-100 last:border-0"
                          >
                            <span>Yr {r.year}</span>
                            <span>{r.factor.toFixed(4)}</span>
                            <span>{r.presentValue !== null ? formatExamNumber(r.presentValue, 2) : '—'}</span>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const tableRows: string[][] = [
                            ['Year', `PVF @ ${rateStr}%`, 'Cash Flow', 'Present Value'],
                            ...formulaResult.rows.map((r) => [
                              `Year ${r.year}`,
                              r.factor.toFixed(4),
                              r.cashFlow !== null ? formatExamNumber(r.cashFlow, 2) : '',
                              r.presentValue !== null ? formatExamNumber(r.presentValue, 2) : '',
                            ]),
                          ];
                          onInsertScheduleTable(tableRows);
                        }}
                        className="w-full py-1.5 text-xs font-medium bg-sky-600 text-white hover:bg-sky-700 rounded-lg cursor-pointer"
                      >
                        Insert PVF Schedule Table on Sheet
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-baseline justify-between">
                        <span className="text-[11px] text-slate-500">
                          {formulaResult.kind === 'factor' && formulaResult.factor !== null
                            ? `Factor: ${formulaResult.factor.toFixed(4)}`
                            : 'Effective Rate'}
                        </span>
                        <span className="font-mono tabular-nums text-base font-bold text-slate-900">
                          {formulaResult.display}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{formulaResult.note}</p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInsertValue(formulaResult.display)}
                          className="flex-1 py-1.5 text-xs font-medium bg-sky-600 text-white hover:bg-sky-700 rounded-lg cursor-pointer"
                        >
                          Insert Result
                        </button>
                        <button
                          type="button"
                          onClick={() => openSaveDialog(formulaResult.numeric, formulaResult.note)}
                          className="py-1.5 px-2.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 hover:bg-slate-100 rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          Save
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'vars' && (
              <div className="space-y-2">
                {savedVars.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    No saved calculations yet. Evaluate in Calc or PVF/Formulae and click Save Var to
                    reuse values across your answer and subsequent calculations.
                  </p>
                ) : (
                  savedVars.map((v) => (
                    <div
                      key={v.id}
                      className="p-2.5 border border-slate-200 rounded-lg bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-900 truncate">
                          {v.name}
                        </span>
                        <span className="text-xs font-mono tabular-nums font-bold text-sky-700 shrink-0">
                          {formatExamNumber(v.value, 4)} {v.unit}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{v.formulaNote}</p>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onInsertValue(
                              `${formatExamNumber(v.value, 2)}${v.unit ? ` ${v.unit}` : ''}`,
                            )
                          }
                          className="flex-1 py-1 text-[11px] font-medium bg-white border border-slate-200 hover:border-sky-400 text-slate-800 rounded cursor-pointer"
                        >
                          Insert in Sheet
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            appendToken(v.name);
                            setActiveTab('calc');
                          }}
                          className="px-2 py-1 text-[11px] font-medium bg-sky-50 text-sky-700 hover:bg-sky-100 rounded cursor-pointer"
                        >
                          Use in Calc
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete variable ${v.name}`}
                          onClick={() => onDeleteVariable(v.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Inline Save Variable Prompt */}
            {savePromptOpen && savePendingVal && (
              <div
                data-tour="calc-save-prompt"
                className="p-2.5 bg-sky-50 border border-sky-200 rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Save {formatExamNumber(savePendingVal.val, 4)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSavePromptOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    placeholder="Name (e.g. PV_Lease)"
                    value={saveVarName}
                    onChange={(e) => setSaveVarName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitSaveVariable();
                      }
                    }}
                    className="px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    placeholder="Unit (₹ lakhs)"
                    value={saveVarUnit}
                    onChange={(e) => setSaveVarUnit(e.target.value)}
                    className="px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                  />
                </div>
                <button
                  type="button"
                  onClick={commitSaveVariable}
                  className="w-full py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Save Variable
                </button>
              </div>
            )}
          </div>

          {/* Bottom-Right Resize Grip */}
          <div
            title="Drag to resize calculator"
            onPointerDown={(e) => {
              e.stopPropagation();
              dragStateRef.current = {
                kind: 'resize',
                startX: e.clientX,
                startY: e.clientY,
                origX: rect.x,
                origY: rect.y,
                origW: rect.width,
                origH: rect.height,
              };
            }}
            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-400 hover:text-slate-700"
          >
            <svg viewBox="0 0 12 12" className="w-3 h-3" aria-hidden="true">
              <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
