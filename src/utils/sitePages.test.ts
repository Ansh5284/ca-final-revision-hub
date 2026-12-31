import assert from 'node:assert/strict';
import test from 'node:test';
import { SITE_CONFIG } from '../config/siteConfig';
import {
  buildContactMailtoHref,
  buildPublicInfoPageUrl,
  parsePublicInfoPageParam,
  validateAccountDeletionConfirmation,
  validateSignupPolicyConsent,
} from './sitePages';

test('parsePublicInfoPageParam recognizes privacy, terms, and contact case-insensitively', () => {
  assert.equal(parsePublicInfoPageParam('?page=privacy'), 'privacy');
  assert.equal(parsePublicInfoPageParam('?page=TERMS'), 'terms');
  assert.equal(parsePublicInfoPageParam('?foo=1&page=Contact'), 'contact');
  assert.equal(parsePublicInfoPageParam('?page=unknown'), null);
  assert.equal(parsePublicInfoPageParam(''), null);
});

test('buildPublicInfoPageUrl sets and clears page query param without dropping other params', () => {
  assert.equal(
    buildPublicInfoPageUrl('privacy', { pathname: '/app', search: '' }),
    '/app?page=privacy',
  );
  assert.equal(
    buildPublicInfoPageUrl('contact', { pathname: '/app', search: '?ref=footer&page=privacy' }),
    '/app?ref=footer&page=contact',
  );
  assert.equal(
    buildPublicInfoPageUrl(null, { pathname: '/app', search: '?ref=footer&page=contact' }),
    '/app?ref=footer',
  );
  assert.equal(
    buildPublicInfoPageUrl(null, { pathname: '/app', search: '?page=terms' }),
    '/app',
  );
});

test('buildContactMailtoHref uses configured support email and encodes subject/body', () => {
  assert.equal(buildContactMailtoHref(), `mailto:${SITE_CONFIG.supportEmail}`);
  const href = buildContactMailtoHref('Privacy & Data Deletion', 'Hello Ansh, please assist.');
  assert.ok(href.startsWith(`mailto:${SITE_CONFIG.supportEmail}?`));
  assert.ok(href.includes('subject=Privacy%20%26%20Data%20Deletion'));
  assert.ok(href.includes('body=Hello%20Ansh%2C%20please%20assist.'));
});

test('validateSignupPolicyConsent blocks unchecked consent and allows checked consent', () => {
  assert.ok(validateSignupPolicyConsent(false));
  assert.equal(validateSignupPolicyConsent(true), null);
});

test('validateAccountDeletionConfirmation requires password and exact DELETE phrase', () => {
  assert.ok(
    validateAccountDeletionConfirmation({ currentPassword: '', confirmPhrase: 'DELETE' }),
  );
  assert.ok(
    validateAccountDeletionConfirmation({ currentPassword: 'MyPassword!12', confirmPhrase: 'DEL' }),
  );
  assert.equal(
    validateAccountDeletionConfirmation({ currentPassword: 'MyPassword!12', confirmPhrase: 'delete' }),
    null,
  );
  assert.equal(
    validateAccountDeletionConfirmation({ currentPassword: 'MyPassword!12', confirmPhrase: ' DELETE ' }),
    null,
  );
});
