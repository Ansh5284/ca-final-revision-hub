/**
 * Strong Password Policy Validator for CA Final Revision Hub
 *
 * Because the user's login password wraps their zero-knowledge AES-256-GCM
 * Master Vault Key (protecting private answer scripts, handwritten images,
 * and PDFs), we enforce a strong, modern password policy on account creation
 * and password changes.
 */

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export interface PasswordRuleCheck {
  id:
    | 'length'
    | 'uppercase'
    | 'lowercase'
    | 'number'
    | 'symbol'
    | 'no_edge_spaces'
    | 'no_personal_or_common';
  label: string;
  passed: boolean;
}

export type PasswordStrengthLabel = 'Weak' | 'Fair' | 'Good' | 'Strong';

export interface PasswordPolicyResult {
  isValid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: PasswordStrengthLabel;
  checks: PasswordRuleCheck[];
  firstError: string | null;
}

const COMMON_WEAK_SUBSTRINGS = [
  'password',
  'passw0rd',
  '123456',
  '12345678',
  'qwerty',
  'admin123',
  'welcome1',
  'letmein',
  'iloveyou',
  'cafinal123',
  'icai1234',
];

function extractEmailLocalPart(email?: string): string {
  if (!email) return '';
  const atIndex = email.indexOf('@');
  const raw = atIndex >= 0 ? email.slice(0, atIndex) : email;
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function evaluatePasswordPolicy(
  password: string,
  options?: { email?: string },
): PasswordPolicyResult {
  const hasMinLength = password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
  const hasNoEdgeSpaces = password.length === 0 || (password === password.trim());

  const lower = password.toLowerCase();
  const normalizedAlphaNum = lower.replace(/[^a-z0-9]/g, '');
  const emailLocal = extractEmailLocalPart(options?.email);
  const containsEmailPart =
    emailLocal.length >= 4 && normalizedAlphaNum.includes(emailLocal);
  const containsCommonWeak = COMMON_WEAK_SUBSTRINGS.some((word) => lower.includes(word));
  const notPersonalOrCommon = password.length > 0 && !containsEmailPart && !containsCommonWeak;

  const checks: PasswordRuleCheck[] = [
    {
      id: 'length',
      label: `At least ${MIN_PASSWORD_LENGTH} characters (max ${MAX_PASSWORD_LENGTH})`,
      passed: hasMinLength,
    },
    {
      id: 'uppercase',
      label: 'At least one uppercase letter (A-Z)',
      passed: hasUppercase,
    },
    {
      id: 'lowercase',
      label: 'At least one lowercase letter (a-z)',
      passed: hasLowercase,
    },
    {
      id: 'number',
      label: 'At least one number (0-9)',
      passed: hasNumber,
    },
    {
      id: 'symbol',
      label: 'At least one special character (!@#$%^&*)',
      passed: hasSymbol,
    },
    {
      id: 'no_edge_spaces',
      label: 'No leading or trailing spaces',
      passed: hasNoEdgeSpaces && password.length > 0,
    },
    {
      id: 'no_personal_or_common',
      label: 'Not a common password or your email username',
      passed: notPersonalOrCommon,
    },
  ];

  const isValid = checks.every((c) => c.passed);

  // Compute human-friendly strength score 0..4
  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (password.length > 0) {
    const passedCount = checks.filter((c) => c.passed).length;
    if (isValid && password.length >= 15) {
      score = 4;
    } else if (isValid) {
      score = 3;
    } else if (passedCount >= 5 && password.length >= 10) {
      score = 2;
    } else {
      score = 1;
    }
  }

  const label: PasswordStrengthLabel =
    score >= 4 ? 'Strong' : score === 3 ? 'Good' : score === 2 ? 'Fair' : 'Weak';

  let firstError: string | null = null;
  if (!password) {
    firstError = 'Password is required.';
  } else if (!hasNoEdgeSpaces) {
    firstError = 'Password cannot start or end with a space.';
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    firstError = `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  } else if (password.length > MAX_PASSWORD_LENGTH) {
    firstError = `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  } else if (!hasUppercase) {
    firstError = 'Include at least one uppercase letter (A-Z).';
  } else if (!hasLowercase) {
    firstError = 'Include at least one lowercase letter (a-z).';
  } else if (!hasNumber) {
    firstError = 'Include at least one number (0-9).';
  } else if (!hasSymbol) {
    firstError = 'Include at least one special character (such as !@#$%^&*).';
  } else if (containsEmailPart) {
    firstError = 'Do not include your email username inside your password.';
  } else if (containsCommonWeak) {
    firstError = 'Choose a stronger password without common predictable phrases.';
  }

  return {
    isValid,
    score,
    label,
    checks,
    firstError,
  };
}
