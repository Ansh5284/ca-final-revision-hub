import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePasswordPolicy, MIN_PASSWORD_LENGTH } from './passwordPolicy';

describe('evaluatePasswordPolicy', () => {
  it('accepts a strong 12+ char password meeting all rules', () => {
    const res = evaluatePasswordPolicy('Audit@IndAS115!', { email: 'student@example.com' });
    assert.equal(res.isValid, true);
    assert.equal(res.firstError, null);
    assert.ok(res.score >= 3);
  });

  it('rejects passwords shorter than 12 characters', () => {
    const res = evaluatePasswordPolicy('Ab1!short');
    assert.equal(res.isValid, false);
    assert.match(res.firstError || '', new RegExp(`${MIN_PASSWORD_LENGTH}`));
  });

  it('rejects passwords missing uppercase, lowercase, digit, or symbol', () => {
    assert.equal(evaluatePasswordPolicy('lowercase12345!').isValid, false);
    assert.equal(evaluatePasswordPolicy('UPPERCASE12345!').isValid, false);
    assert.equal(evaluatePasswordPolicy('NoDigitsHere!!').isValid, false);
    assert.equal(evaluatePasswordPolicy('NoSymbols12345').isValid, false);
  });

  it('rejects leading or trailing whitespace', () => {
    const res = evaluatePasswordPolicy(' StrongPass#2026');
    assert.equal(res.isValid, false);
    assert.match(res.firstError || '', /space/i);
  });

  it('rejects passwords containing the email username or common weak words', () => {
    const emailLeak = evaluatePasswordPolicy('AnshJain@2026#99', {
      email: 'anshjain@example.com',
    });
    assert.equal(emailLeak.isValid, false);
    assert.match(emailLeak.firstError || '', /email/i);

    const commonWeak = evaluatePasswordPolicy('MyPassword@2026!');
    assert.equal(commonWeak.isValid, false);
    assert.match(commonWeak.firstError || '', /common/i);
  });
});
