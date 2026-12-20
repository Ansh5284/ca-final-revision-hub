/**
 * Pure Financial Calculator & Reusable Variable Utilities for the Descriptive Answer Lab.
 * Strictly mathematical / financial computation helpers (PVF, PVAF, CVF, FVAF, EAR, expression parser).
 * Intentionally contains NO legal sections, standards, or statutory references.
 */

export type CashFlowTiming = 'end' | 'start';

export interface SavedCalculationVariable {
  id: string;
  name: string;
  value: number;
  unit: string;
  formulaNote: string;
  createdAt: string;
}

export interface FormulaCalculationResult {
  factor: number;
  computedAmount: number | null;
  displayValue: number;
  formulaNote: string;
}

export interface DiscountScheduleRow {
  year: number;
  factor: number;
  cashFlow: number | null;
  presentValue: number | null;
}

export function sanitizeVariableName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  const prefixed = /^[0-9]/.test(cleaned) ? `V_${cleaned}` : cleaned;
  return prefixed.slice(0, 28);
}

export function formatExamNumber(value: number, maxDecimals = 4): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(maxDecimals));
  return rounded.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * Present Value Factor (PVF) for a single lump-sum cash flow.
 * - Year End:   1 / (1 + r)^n
 * - Year Start: 1 / (1 + r)^(n - 1)   (for n >= 1; if n === 0 -> 1)
 */
export function computePVF(params: {
  ratePercent: number;
  periods: number;
  amount?: number | null;
  timing: CashFlowTiming;
}): FormulaCalculationResult {
  const r = params.ratePercent / 100;
  const n = Math.max(0, params.periods);
  if (!Number.isFinite(r) || r <= -1 || !Number.isFinite(n)) {
    throw new Error('Enter a valid interest rate (> -100%) and non-negative period.');
  }
  const exponent = params.timing === 'start' ? Math.max(0, n - 1) : n;
  const factor = 1 / Math.pow(1 + r, exponent);
  const hasAmount = typeof params.amount === 'number' && Number.isFinite(params.amount);
  const computedAmount = hasAmount ? params.amount! * factor : null;
  const timingLabel = params.timing === 'start' ? 'Yr Start' : 'Yr End';
  const formulaNote = hasAmount
    ? `PVF(${params.ratePercent}%, n=${n}, ${timingLabel}) × ${formatExamNumber(params.amount!, 2)}`
    : `PVF(${params.ratePercent}%, n=${n}, ${timingLabel})`;

  return {
    factor: Number(factor.toFixed(6)),
    computedAmount: computedAmount !== null ? Number(computedAmount.toFixed(4)) : null,
    displayValue:
      computedAmount !== null ? Number(computedAmount.toFixed(2)) : Number(factor.toFixed(4)),
    formulaNote,
  };
}

/**
 * Present Value Annuity Factor (PVAF) for equal periodic cash flows.
 * - Year End (Ordinary Annuity): (1 - (1 + r)^(-n)) / r
 * - Year Start (Annuity Due):    PVAF_end × (1 + r)
 */
export function computePVAF(params: {
  ratePercent: number;
  periods: number;
  amount?: number | null;
  timing: CashFlowTiming;
}): FormulaCalculationResult {
  const r = params.ratePercent / 100;
  const n = Math.max(0, params.periods);
  if (!Number.isFinite(r) || r <= -1 || !Number.isFinite(n)) {
    throw new Error('Enter a valid interest rate (> -100%) and non-negative years.');
  }

  let factor: number;
  if (n === 0) {
    factor = 0;
  } else if (Math.abs(r) < 1e-12) {
    factor = n;
  } else {
    const ordinary = (1 - Math.pow(1 + r, -n)) / r;
    factor = params.timing === 'start' ? ordinary * (1 + r) : ordinary;
  }

  const hasAmount = typeof params.amount === 'number' && Number.isFinite(params.amount);
  const computedAmount = hasAmount ? params.amount! * factor : null;
  const timingLabel = params.timing === 'start' ? 'Yr Start / Due' : 'Yr End';
  const formulaNote = hasAmount
    ? `PVAF(${params.ratePercent}%, ${n}y, ${timingLabel}) × ${formatExamNumber(params.amount!, 2)}`
    : `PVAF(${params.ratePercent}%, ${n}y, ${timingLabel})`;

  return {
    factor: Number(factor.toFixed(6)),
    computedAmount: computedAmount !== null ? Number(computedAmount.toFixed(4)) : null,
    displayValue:
      computedAmount !== null ? Number(computedAmount.toFixed(2)) : Number(factor.toFixed(4)),
    formulaNote,
  };
}

/**
 * Compounding / Future Value Factor (CVF) for a single cash flow.
 * - Year Start: (1 + r)^n
 * - Year End:   (1 + r)^(n - 1)   (for n >= 1)
 */
export function computeCVF(params: {
  ratePercent: number;
  periods: number;
  amount?: number | null;
  timing: CashFlowTiming;
}): FormulaCalculationResult {
  const r = params.ratePercent / 100;
  const n = Math.max(0, params.periods);
  if (!Number.isFinite(r) || r <= -1 || !Number.isFinite(n)) {
    throw new Error('Enter a valid interest rate (> -100%) and non-negative periods.');
  }
  const exponent = params.timing === 'end' ? Math.max(0, n - 1) : n;
  const factor = Math.pow(1 + r, exponent);
  const hasAmount = typeof params.amount === 'number' && Number.isFinite(params.amount);
  const computedAmount = hasAmount ? params.amount! * factor : null;
  const timingLabel = params.timing === 'start' ? 'Yr Start' : 'Yr End';
  const formulaNote = hasAmount
    ? `CVF(${params.ratePercent}%, ${n}y, ${timingLabel}) × ${formatExamNumber(params.amount!, 2)}`
    : `CVF(${params.ratePercent}%, ${n}y, ${timingLabel})`;

  return {
    factor: Number(factor.toFixed(6)),
    computedAmount: computedAmount !== null ? Number(computedAmount.toFixed(4)) : null,
    displayValue:
      computedAmount !== null ? Number(computedAmount.toFixed(2)) : Number(factor.toFixed(4)),
    formulaNote,
  };
}

/**
 * Future Value Annuity Factor (FVAF).
 * - Year End (Ordinary): ((1 + r)^n - 1) / r
 * - Year Start (Due):    FVAF_end × (1 + r)
 */
export function computeFVAF(params: {
  ratePercent: number;
  periods: number;
  amount?: number | null;
  timing: CashFlowTiming;
}): FormulaCalculationResult {
  const r = params.ratePercent / 100;
  const n = Math.max(0, params.periods);
  if (!Number.isFinite(r) || r <= -1 || !Number.isFinite(n)) {
    throw new Error('Enter a valid interest rate (> -100%) and non-negative periods.');
  }
  let factor: number;
  if (n === 0) {
    factor = 0;
  } else if (Math.abs(r) < 1e-12) {
    factor = n;
  } else {
    const ordinary = (Math.pow(1 + r, n) - 1) / r;
    factor = params.timing === 'start' ? ordinary * (1 + r) : ordinary;
  }

  const hasAmount = typeof params.amount === 'number' && Number.isFinite(params.amount);
  const computedAmount = hasAmount ? params.amount! * factor : null;
  const timingLabel = params.timing === 'start' ? 'Yr Start / Due' : 'Yr End';
  const formulaNote = hasAmount
    ? `FVAF(${params.ratePercent}%, ${n}y, ${timingLabel}) × ${formatExamNumber(params.amount!, 2)}`
    : `FVAF(${params.ratePercent}%, ${n}y, ${timingLabel})`;

  return {
    factor: Number(factor.toFixed(6)),
    computedAmount: computedAmount !== null ? Number(computedAmount.toFixed(4)) : null,
    displayValue:
      computedAmount !== null ? Number(computedAmount.toFixed(2)) : Number(factor.toFixed(4)),
    formulaNote,
  };
}

/**
 * Effective Annual Rate (EAR) in percentage terms.
 * compoundingPerYear = 0 means continuous compounding (e^r - 1).
 */
export function computeEAR(params: {
  nominalRatePercent: number;
  compoundingPerYear: number;
}): { earPercent: number; formulaNote: string } {
  const r = params.nominalRatePercent / 100;
  const m = params.compoundingPerYear;
  if (!Number.isFinite(r) || !Number.isFinite(m) || m < 0) {
    throw new Error('Enter a valid nominal rate and compounding frequency.');
  }
  const ear = m === 0 ? Math.exp(r) - 1 : Math.pow(1 + r / m, m) - 1;
  const freqLabel = m === 0 ? 'Continuous' : `${m}×/yr`;
  return {
    earPercent: Number((ear * 100).toFixed(4)),
    formulaNote: `EAR(${params.nominalRatePercent}%, ${freqLabel})`,
  };
}

/**
 * Generates a year-by-year PVF schedule (capped to 20 years) ready to insert as a table.
 */
export function generatePVFSchedule(params: {
  ratePercent: number;
  periods: number;
  timing: CashFlowTiming;
  annualCashFlow?: number | null;
}): DiscountScheduleRow[] {
  const count = Math.min(20, Math.max(1, Math.floor(params.periods)));
  const rows: DiscountScheduleRow[] = [];
  for (let year = 1; year <= count; year++) {
    const res = computePVF({
      ratePercent: params.ratePercent,
      periods: year,
      amount: params.annualCashFlow,
      timing: params.timing,
    });
    rows.push({
      year,
      factor: Number(res.factor.toFixed(4)),
      cashFlow:
        typeof params.annualCashFlow === 'number' && Number.isFinite(params.annualCashFlow)
          ? params.annualCashFlow
          : null,
      presentValue:
        res.computedAmount !== null ? Number(res.computedAmount.toFixed(2)) : null,
    });
  }
  return rows;
}

// ============================================================================
// SAFE RECURSIVE-DESCENT MATH EXPRESSION EVALUATOR (NO eval / NO Function)
// ============================================================================
type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function tokenizeExpression(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        if (s[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid number format in expression.');
        numStr += s[i++];
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${numStr}".`);
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        ident += s[i++];
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '%') {
      // Treat trailing % as / 100
      tokens.push({ type: 'op', value: '/' });
      tokens.push({ type: 'num', value: 100 });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in calculation.`);
  }

  return tokens;
}

export function evaluateMathExpression(
  expression: string,
  variables: Record<string, number> = {},
): number {
  const trimmed = expression.trim();
  if (!trimmed) {
    throw new Error('Enter a calculation expression.');
  }
  if (trimmed.length > 300) {
    throw new Error('Expression is too long (max 300 characters).');
  }

  // Case-insensitive lookup map for saved variable names
  const varLookup = new Map<string, number>();
  for (const [k, v] of Object.entries(variables)) {
    if (Number.isFinite(v)) {
      varLookup.set(k.toLowerCase(), v);
    }
  }

  const tokens = tokenizeExpression(trimmed);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (true) {
      const next = peek();
      if (next?.type === 'op' && (next.value === '+' || next.value === '-')) {
        consume();
        const right = parseTerm();
        left = next.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (true) {
      const next = peek();
      if (next?.type === 'op' && (next.value === '*' || next.value === '/')) {
        consume();
        const right = parsePower();
        if (next.value === '/') {
          if (Math.abs(right) < 1e-15) throw new Error('Division by zero.');
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    const next = peek();
    if (next?.type === 'op' && next.value === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    const next = peek();
    if (next?.type === 'op' && (next.value === '+' || next.value === '-')) {
      consume();
      const val = parseUnary();
      return next.value === '-' ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }

    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      const closing = peek();
      if (closing?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis ")".');
      }
      consume();
      return val;
    }

    if (tok.type === 'ident') {
      consume();
      const lower = tok.value.toLowerCase();
      // Built-in math functions: sqrt(x), abs(x), ln(x), log(x), exp(x), round(x, d)
      if (peek()?.type === 'lparen') {
        consume();
        const args: number[] = [parseExpression()];
        while (peek()?.type === 'comma') {
          consume();
          args.push(parseExpression());
        }
        if (peek()?.type !== 'rparen') {
          throw new Error(`Missing closing ")" for ${tok.value}().`);
        }
        consume();

        if (lower === 'sqrt') {
          if (args[0] < 0) throw new Error('Cannot take square root of a negative number.');
          return Math.sqrt(args[0]);
        }
        if (lower === 'abs') return Math.abs(args[0]);
        if (lower === 'ln') {
          if (args[0] <= 0) throw new Error('ln() requires a positive number.');
          return Math.log(args[0]);
        }
        if (lower === 'log') {
          if (args[0] <= 0) throw new Error('log() requires a positive number.');
          return Math.log10(args[0]);
        }
        if (lower === 'exp') return Math.exp(args[0]);
        if (lower === 'round') {
          const digits = args[1] !== undefined ? Math.min(8, Math.max(0, Math.floor(args[1]))) : 2;
          const factor = Math.pow(10, digits);
          return Math.round(args[0] * factor) / factor;
        }
        throw new Error(`Unknown function "${tok.value}".`);
      }

      if (varLookup.has(lower)) {
        return varLookup.get(lower)!;
      }
      throw new Error(`Unknown variable "${tok.value}". Save it in the Variable Bank first.`);
    }

    throw new Error('Unexpected token in expression.');
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing input in calculation.');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Calculation overflowed or produced an invalid number.');
  }
  return Number(result.toFixed(6));
}
