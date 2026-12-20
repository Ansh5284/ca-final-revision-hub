import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCVF,
  computeEAR,
  computeFVAF,
  computePVAF,
  computePVF,
  evaluateMathExpression,
  generatePVFSchedule,
  sanitizeVariableName,
} from './descriptiveCalc.ts';

test('PVF and PVAF match CA Final financial math for both Year End and Year Start', () => {
  // 10-year 8% ordinary PVAF = 6.710081
  const pvafEnd = computePVAF({ ratePercent: 8, periods: 10, amount: 9, timing: 'end' });
  assert.ok(Math.abs(pvafEnd.factor - 6.710081) < 0.0001);
  assert.ok(Math.abs((pvafEnd.computedAmount || 0) - 60.3907) < 0.01);

  // Annuity due (Year Start) = ordinary * (1 + r)
  const pvafStart = computePVAF({ ratePercent: 8, periods: 10, amount: 9, timing: 'start' });
  assert.ok(Math.abs(pvafStart.factor - pvafEnd.factor * 1.08) < 0.0001);

  // PVF Year 3 @ 10% End = 0.751315; Start (exponent n-1=2) = 0.826446
  const pvfEnd = computePVF({ ratePercent: 10, periods: 3, amount: 1000, timing: 'end' });
  const pvfStart = computePVF({ ratePercent: 10, periods: 3, amount: 1000, timing: 'start' });
  assert.ok(Math.abs(pvfEnd.factor - 0.751315) < 0.0001);
  assert.ok(Math.abs(pvfStart.factor - 0.826446) < 0.0001);
});

test('CVF, FVAF, EAR, and PVF Schedule compute accurately', () => {
  const cvf = computeCVF({ ratePercent: 10, periods: 2, amount: 1000, timing: 'start' });
  assert.equal(cvf.displayValue, 1210);

  const fvaf = computeFVAF({ ratePercent: 10, periods: 3, amount: 100, timing: 'end' });
  assert.equal(fvaf.displayValue, 331);

  const ear = computeEAR({ nominalRatePercent: 12, compoundingPerYear: 4 });
  assert.ok(Math.abs(ear.earPercent - 12.5509) < 0.001);

  const schedule = generatePVFSchedule({
    ratePercent: 10,
    periods: 3,
    timing: 'end',
    annualCashFlow: 100,
  });
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].year, 1);
  assert.ok(Math.abs((schedule[0].presentValue || 0) - 90.91) < 0.02);
});

test('evaluateMathExpression supports saved variables, precedence, functions, and blocks unsafe tokens', () => {
  const vars = {
    PV_Lease: 60.39,
    Prepay: 10,
    FV: 100,
    Carrying: 60,
  };
  // ROU Asset = Carrying * ((PV_Lease + Prepay) / FV) = 60 * 0.7039 = 42.234
  const rou = evaluateMathExpression('Carrying * ((PV_Lease + Prepay) / FV)', vars);
  assert.ok(Math.abs(rou - 42.234) < 0.001);

  // Percentage and functions
  assert.equal(evaluateMathExpression('500000 * 5.2% / 4'), 6500);
  assert.equal(evaluateMathExpression('sqrt(144) + 2^3'), 20);

  // Reject unsafe/unknown input cleanly
  assert.throws(() => evaluateMathExpression('process.exit(1)'));
  assert.throws(() => evaluateMathExpression('10 / 0'));
  assert.throws(() => evaluateMathExpression('UnknownVar + 5', vars));
  assert.equal(sanitizeVariableName('1st Lease PV!'), 'V_1st_Lease_PV');
});
