import { SITE_CONFIG } from '../config/siteConfig';

export type PublicInfoPageId = 'privacy' | 'terms' | 'contact';

const VALID_INFO_PAGES: ReadonlySet<string> = new Set<PublicInfoPageId>([
  'privacy',
  'terms',
  'contact',
]);

/**
 * Parses ?page=privacy | ?page=terms | ?page=contact from a URL query string.
 */
export function parsePublicInfoPageParam(search: string): PublicInfoPageId | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get('page') || '').trim().toLowerCase();
    if (VALID_INFO_PAGES.has(raw)) {
      return raw as PublicInfoPageId;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Updates or removes the ?page query parameter cleanly while keeping unrelated params intact.
 */
export function buildPublicInfoPageUrl(
  page: PublicInfoPageId | null,
  currentLocation?: { pathname: string; search: string },
): string {
  const pathname = currentLocation?.pathname || '/';
  const params = new URLSearchParams(currentLocation?.search || '');
  if (page) {
    params.set('page', page);
  } else {
    params.delete('page');
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Builds a properly encoded mailto: URL targeting the public support contact email.
 */
export function buildContactMailtoHref(subject?: string, body?: string): string {
  const queryParts: string[] = [];
  if (subject && subject.trim()) {
    queryParts.push(`subject=${encodeURIComponent(subject.trim())}`);
  }
  if (body && body.trim()) {
    queryParts.push(`body=${encodeURIComponent(body.trim())}`);
  }
  const base = `mailto:${SITE_CONFIG.supportEmail}`;
  return queryParts.length > 0 ? `${base}?${queryParts.join('&')}` : base;
}

/**
 * Validates that a new user explicitly accepted the Privacy Policy & Terms before account creation.
 */
export function validateSignupPolicyConsent(accepted: boolean): string | null {
  if (!accepted) {
    return 'Please review and agree to the Privacy Policy and Terms of Use before creating your account.';
  }
  return null;
}

/**
 * Validates inputs for the self-service irreversible account & data deletion flow.
 */
export function validateAccountDeletionConfirmation(params: {
  currentPassword: string;
  confirmPhrase: string;
}): string | null {
  if (!params.currentPassword) {
    return 'Enter your current account password to verify ownership before deleting your account.';
  }
  if (params.confirmPhrase.trim().toUpperCase() !== 'DELETE') {
    return 'Type DELETE in the confirmation box to permanently erase your account and encrypted vault.';
  }
  return null;
}
