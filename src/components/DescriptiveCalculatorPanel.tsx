import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Calculator,
  CornerDownLeft,
  Delete,
  FunctionSquare,
  Plus,
  Table2,
  Trash2,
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
import { createTableBlock, type AnswerTableBlock } from '../utils/descriptiveCanvas';

interface DescriptiveCalculatorPanelProps {
  variables: SavedCalculationVariable[];
  onSaveVariable: (variable: SavedCalculationVariable) => void;
  onDeleteVariable: (id: string) => void;
  onInsertValueToAnswer: (text: string) => void;
  onInsertTableToAnswer: (table: AnswerTableBlock) => void;
}

type CalcModeTab = 'calculator' | 'formulae';
type FormulaKind = 'pvf' | 'pvaf' | 'cvf' | 'fvaf' | 'ear' | 'schedule';

const KEYPAD_BUTTONS = [
  '7', '8', '9', '/',
  '4', '5', '6', '*',
  '1', '2', '3', '-',
  '0', '.', '(', ')',
];

const UNIT_OPTIONS = ['₹ Lakh', '₹', '₹ Cr', 'USD', '%', 'factor', 'units'];

export const DescriptiveCalculatorPanel: React.FC<DescriptiveCalculatorPanelProps> = ({
  variables,
  onSaveVariable,
  onDeleteVariable,
  onInsertValueToAnswer,
  onInsertTableToAnswer,
}) => {
  const [activeTab, setActiveTab] = useState<CalcModeTab>('calculator');

  // Expression calculator state
  const [expression, setExpression] = useState('');
  const [calcResult, setCalcResult] = useState<number | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [lastExprLabel, setLastExprLabel] = useState('');

  // Quick Save-as-Variable form state
  const [varNameInput, setVarNameInput] = useState('');
  const [varUnitInput, setVarUnitInput] = useState('₹ Lakh');
  const [varFeedback, setVarFeedback] = useState<string | null>(null);

  // Financial formula state
  const [formulaKind, setFormulaKind] = useState<FormulaKind>('pvaf');
  const [rateStr, setRateStr] = useState('8');
  const [periodsStr, setPeriodsStr] = useState('10');
  const [timing, setTiming] = useState<CashFlowTiming>('end');
  const [amountStr, setAmountStr] = useState('9');
  const [compoundingFreq, setCompoundingFreq] = useState('4');

  const variableMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const v of variables) {
      map[v.name] = v.value;
    }
    return map;
  }, [variables]);

  const handleEvaluateExpression = () => {
    setCalcError(null);
    setVarFeedback(null);
    try {
      const val = evaluateMathExpression(expression, variableMap);
      setCalcResult(val);
      setLastExprLabel(expression.trim());
    } catch (err) {
      setCalcResult(null);
      setCalcError(err instanceof Error ? err.message : 'Invalid calculation.');
    }
  };

  const handleAppendToken = (token: string) => {
    setCalcError(null);
    setExpression((prev) => `${prev}${token}`);
  };

  const handleSaveComputedValue = (
    value: number,
    defaultBaseName: string,
    formulaNote: string,
    overrideUnit?: string,
  ) => {
    const cleaned = sanitizeVariableName(varNameInput || defaultBaseName);
    if (!cleaned) {
      setVarFeedback('Enter a short variable name (e.g., PV_Lease or ROU_Asset).');
      return;
    }
    const existingWithSameName = variables.find(
      (v) => v.name.toLowerCase() === cleaned.toLowerCase(),
    );
    const finalName = existingWithSameName ? `${cleaned}_${variables.length + 1}` : cleaned;

    onSaveVariable({
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: finalName,
      value: Number(value.toFixed(4)),
      unit: overrideUnit ?? varUnitInput,
      formulaNote,
      createdAt: new Date().toISOString(),
    });
    setVarNameInput('');
    setVarFeedback(`Saved ${finalName} = ${formatExamNumber(value, 4)}`);
  };

  // Live financial formula calculation
  const formulaPreview = useMemo(() => {
    const rate = Number(rateStr);
    const periods = Number(periodsStr);
    const amount = amountStr.trim() === '' ? null : Number(amountStr);
    const freq = Number(compoundingFreq);

    try {
      if (formulaKind === 'ear') {
        const res = computeEAR({ nominalRatePercent: rate, compoundingPerYear: freq });
        return { kind: 'ear' as const, ear: res, error: null };
      }
      if (formulaKind === 'schedule') {
        if (!Number.isFinite(rate) || !Number.isFinite(periods) || periods < 1) {
          return { kind: 'schedule' as const, rows: [], totalPv: null, error: 'Enter rate and years (1–20).' };
        }
        const rows = generatePVFSchedule({
          ratePercent: rate,
          periods,
          timing,
          annualCashFlow: amount,
        });
        const totalPv =
          amount !== null && Number.isFinite(amount)
            ? Number(rows.reduce((sum, r) => sum + (r.presentValue || 0), 0).toFixed(2))
            : null;
        return { kind: 'schedule' as const, rows, totalPv, error: null };
      }
      if (formulaKind === 'pvf') {
        return {
          kind: 'factor' as const,
          res: computePVF({ ratePercent: rate, periods, amount, timing }),
          error: null,
        };
      }
      if (formulaKind === 'pvaf') {
        return {
          kind: 'factor' as const,
          res: computePVAF({ ratePercent: rate, periods, amount, timing }),
          error: null,
        };
      }
      if (formulaKind === 'cvf') {
        return {
          kind: 'factor' as const,
          res: computeCVF({ ratePercent: rate, periods, amount, timing }),
          error: null,
        };
      }
      return {
        kind: 'factor' as const,
        res: computeFVAF({ ratePercent: rate, periods, amount, timing }),
        error: null,
      };
    } catch (err) {
      return {
        kind: 'error' as const,
        error: err instanceof Error ? err.message : 'Check formula inputs.',
      };
    }
  }, [formulaKind, rateStr, periodsStr, amountStr, timing, compoundingFreq]);

  const handleInsertScheduleTable = () => {
    if (formulaPreview.kind !== 'schedule' || formulaPreview.rows.length === 0) return;
    const timingLabel = timing === 'start' ? 'Year Start' : 'Year End';
    const hasCf = formulaPreview.rows.some((r) => r.cashFlow !== null);
    const initialRows = formulaPreview.rows.map((row) =>
      hasCf
        ? [
            `Year ${row.year}`,
            formatExamNumber(row.cashFlow ?? 0, 2),
            row.factor.toFixed(4),
            formatExamNumber(row.presentValue ?? 0, 2),
          ]
        : [`Year ${row.year}`, row.factor.toFixed(4)],
    );
    if (hasCf && formulaPreview.totalPv !== null) {
      initialRows.push([
        'Total Present Value',
        '',
        '',
        formatExamNumber(formulaPreview.totalPv, 2),
      ]);
    }

    const table = createTableBlock(hasCf ? 'schedule' : 'custom', {
      title: `PVF Discounting Schedule (${rateStr}% p.a., ${timingLabel})`,
      cols: hasCf ? 4 : 2,
      headers: hasCf
        ? ['Year', 'Cash Flow', `PVF (${rateStr}%)`, 'Present Value']
        : ['Year', `PVF (${rateStr}%)`],
      initialRows,
    });
    onInsertTableToAnswer(table);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
      {/* Header & Mode Switcher */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Calculator className="w-4 h-4 text-slate-700 shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 truncate">
            Calculator & Saved Variables
          </h3>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'calculator'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Calculator
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('formulae')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'formulae'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            PVF / Formulae
          </button>
        </div>
      </div>

      {/* Main Tool Body */}
      <div className="p-4 space-y-4">
        {activeTab === 'calculator' ? (
          <div className="space-y-3">
            {/* Expression Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Type numbers or saved variable names</span>
                <span className="font-mono">+, −, ×, ÷, ^, %, sqrt()</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={expression}
                  onChange={(e) => {
                    setExpression(e.target.value);
                    setCalcError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleEvaluateExpression();
                    }
                  }}
                  placeholder="e.g., 9 * 6.7101 + 10  or  PV_Lease / 100"
                  aria-label="Calculator expression"
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleEvaluateExpression}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold whitespace-nowrap cursor-pointer"
                >
                  =
                </button>
              </div>
            </div>

            {/* Result Readout */}
            {calcError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {calcError}
              </p>
            )}

            {calcResult !== null && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-indigo-800 font-medium truncate">
                    Result ({lastExprLabel})
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatExamNumber(calcResult, 4)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={varNameInput}
                    onChange={(e) => setVarNameInput(e.target.value)}
                    placeholder="Variable name (e.g. ROU_Asset)"
                    className="flex-1 min-w-[130px] px-2.5 py-1.5 text-xs rounded-md border border-indigo-200 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <select
                    value={varUnitInput}
                    onChange={(e) => setVarUnitInput(e.target.value)}
                    aria-label="Variable unit"
                    className="px-2 py-1.5 text-xs rounded-md border border-indigo-200 bg-white text-slate-700"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveComputedValue(
                        calcResult,
                        `Calc_${variables.length + 1}`,
                        lastExprLabel,
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save Var
                  </button>
                  <button
                    type="button"
                    onClick={() => onInsertValueToAnswer(formatExamNumber(calcResult, 2))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    Insert
                  </button>
                </div>
              </div>
            )}

            {/* Compact Keypad */}
            <div className="grid grid-cols-4 gap-1.5">
              {KEYPAD_BUTTONS.map((btn) => (
                <button
                  key={btn}
                  type="button"
                  onClick={() => handleAppendToken(btn)}
                  className="py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-mono font-semibold text-slate-800 transition-colors cursor-pointer"
                >
                  {btn === '*' ? '×' : btn === '/' ? '÷' : btn === '-' ? '−' : btn}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleAppendToken('+')}
                className="py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-mono font-semibold text-slate-800 cursor-pointer"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => handleAppendToken('^')}
                className="py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-mono font-semibold text-slate-700 cursor-pointer"
              >
                x^y
              </button>
              <button
                type="button"
                onClick={() => setExpression((prev) => prev.slice(0, -1))}
                title="Backspace"
                className="py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpression('');
                  setCalcResult(null);
                  setCalcError(null);
                }}
                className="py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                AC
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Formula Picker */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'pvf', label: 'PVF' },
                  { id: 'pvaf', label: 'PVAF' },
                  { id: 'cvf', label: 'CVF' },
                  { id: 'fvaf', label: 'FVAF' },
                  { id: 'ear', label: 'EAR' },
                  { id: 'schedule', label: 'PVF Schedule' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFormulaKind(item.id);
                    setVarFeedback(null);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                    formulaKind === item.id
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Formula Inputs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {formulaKind === 'ear' ? 'Nominal Rate (% p.a.)' : 'Rate (% per period)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={rateStr}
                  onChange={(e) => setRateStr(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {formulaKind === 'ear' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Compounding
                  </label>
                  <select
                    value={compoundingFreq}
                    onChange={(e) => setCompoundingFreq(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="2">Half-Yearly (2×)</option>
                    <option value="4">Quarterly (4×)</option>
                    <option value="12">Monthly (12×)</option>
                    <option value="365">Daily (365×)</option>
                    <option value="0">Continuous (e^r − 1)</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Years / Periods (n)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    step="1"
                    value={periodsStr}
                    onChange={(e) => setPeriodsStr(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}
            </div>

            {formulaKind !== 'ear' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">Cash Flow Timing</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setTiming('end')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                        timing === 'end'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Year End
                    </button>
                    <button
                      type="button"
                      onClick={() => setTiming('start')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                        timing === 'start'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Year Start (Due)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-600">
                      Amount (optional — multiplies factor)
                    </label>
                    {variables.length > 0 && (
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const picked = variables.find((v) => v.id === e.target.value);
                          if (picked) setAmountStr(String(picked.value));
                          e.target.value = '';
                        }}
                        aria-label="Fill amount from saved variable"
                        className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 cursor-pointer"
                      >
                        <option value="">Use Saved Var…</option>
                        {variables.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({formatExamNumber(v.value, 2)})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="Leave blank for pure factor"
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </>
            )}

            {/* Formula Output */}
            {formulaPreview.error ? (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {formulaPreview.error}
              </p>
            ) : formulaPreview.kind === 'factor' ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                      Factor
                    </div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                      {formulaPreview.res.factor.toFixed(4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                      Computed Value
                    </div>
                    <div className="text-base font-bold font-mono tabular-nums text-indigo-800">
                      {formulaPreview.res.computedAmount !== null
                        ? formatExamNumber(formulaPreview.res.computedAmount, 2)
                        : '—'}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 font-mono">
                  {formulaPreview.res.formulaNote}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={varNameInput}
                    onChange={(e) => setVarNameInput(e.target.value)}
                    placeholder={`Name (e.g. ${formulaKind.toUpperCase()}_${periodsStr}y)`}
                    className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs rounded-md border border-indigo-200 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveComputedValue(
                        formulaPreview.res.computedAmount ?? formulaPreview.res.factor,
                        `${formulaKind.toUpperCase()}_${periodsStr}y`,
                        formulaPreview.res.formulaNote,
                        formulaPreview.res.computedAmount !== null ? varUnitInput : 'factor',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save Var
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onInsertValueToAnswer(
                        formulaPreview.res.computedAmount !== null
                          ? formatExamNumber(formulaPreview.res.computedAmount, 2)
                          : formulaPreview.res.factor.toFixed(4),
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    Insert
                  </button>
                </div>
              </div>
            ) : formulaPreview.kind === 'ear' ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-medium text-slate-600">
                    {formulaPreview.ear.formulaNote}
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-indigo-800">
                    {formulaPreview.ear.earPercent.toFixed(2)}%
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveComputedValue(
                        formulaPreview.ear.earPercent,
                        'EAR_Rate',
                        formulaPreview.ear.formulaNote,
                        '%',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save EAR
                  </button>
                  <button
                    type="button"
                    onClick={() => onInsertValueToAnswer(`${formulaPreview.ear.earPercent.toFixed(2)}%`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    Insert
                  </button>
                </div>
              </div>
            ) : formulaPreview.kind === 'schedule' ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                <div className="max-h-44 overflow-y-auto rounded border border-slate-200 bg-white">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-2 py-1 text-left font-semibold">Yr</th>
                        <th className="px-2 py-1 text-right font-semibold">PVF</th>
                        {formulaPreview.totalPv !== null && (
                          <th className="px-2 py-1 text-right font-semibold">PV</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {formulaPreview.rows.map((row) => (
                        <tr key={row.year}>
                          <td className="px-2 py-1 text-slate-700">Y{row.year}</td>
                          <td className="px-2 py-1 text-right text-slate-800">
                            {row.factor.toFixed(4)}
                          </td>
                          {formulaPreview.totalPv !== null && (
                            <td className="px-2 py-1 text-right text-indigo-800 font-semibold">
                              {formatExamNumber(row.presentValue ?? 0, 2)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between gap-2">
                  {formulaPreview.totalPv !== null ? (
                    <span className="text-xs font-semibold text-slate-700 font-mono tabular-nums">
                      Total PV: {formatExamNumber(formulaPreview.totalPv, 2)}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">
                      {formulaPreview.rows.length} discount factors ready
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleInsertScheduleTable}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Insert as Table
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {varFeedback && (
          <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
            {varFeedback}
          </p>
        )}

        {/* Saved Variables Memory Bank */}
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <FunctionSquare className="w-3.5 h-3.5 text-indigo-700" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Saved Calculations ({variables.length})
              </h4>
            </div>
            <span className="text-[11px] text-slate-500">Reuse in Calc or Answer</span>
          </div>

          {variables.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg px-3 py-2.5">
              Save any intermediate working (e.g., PV of lease payments, Net Worth, or Forward Inflow) to reuse it inside calculator formulas or insert straight into your answer tables.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
              {variables.map((v) => (
                <div
                  key={v.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-xs font-mono font-bold text-indigo-800 truncate">
                        {v.name}
                      </span>
                      <span className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                        = {formatExamNumber(v.value, 4)}
                      </span>
                      {v.unit && (
                        <span className="text-[11px] text-slate-500">{v.unit}</span>
                      )}
                    </div>
                    {v.formulaNote && (
                      <p className="text-[11px] text-slate-500 truncate">{v.formulaNote}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('calculator');
                        setExpression((prev) => (prev ? `${prev} ${v.name}` : v.name));
                      }}
                      title="Use this variable in the calculator"
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Calc
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onInsertValueToAnswer(
                          v.unit && v.unit !== 'factor' && v.unit !== 'units'
                            ? `${formatExamNumber(v.value, 2)} ${v.unit}`
                            : formatExamNumber(v.value, 4),
                        )
                      }
                      title="Insert value at active cursor or table cell"
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-800 whitespace-nowrap cursor-pointer"
                    >
                      Insert
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteVariable(v.id)}
                      aria-label={`Delete ${v.name}`}
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
