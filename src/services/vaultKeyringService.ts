import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  generateMasterKeyBytes,
  generateRecoveryKey,
  hashOwnerEmail,
  importMasterVaultKey,
  unwrapMasterKeyBytesWithSecret,
  wrapMasterKeyBytesWithSecret,
} from '../utils/vaultCrypto';
import {
  clearPersistedVaultKey,
  getActiveVaultKey,
  setActiveVaultKey,
} from '../utils/vaultKeyStore';

export interface VaultKeyringDocument {
  ownerId: string;
  ownerEmailHash: string;
  wrappedKeyBase64: string;
  keyIvHex: string;
  keySaltHex: string;
  recoveryWrappedKeyBase64: string;
  recoveryIvHex: string;
  recoverySaltHex: string;
  keyVersion: number;
}

export type VaultUnlockResult =
  | {
      status: 'unlocked';
      key: CryptoKey;
      keyVersion: number;
      createdNewKeyring: boolean;
      oneTimeRecoveryKey?: string;
    }
  | {
      status: 'needs_recovery';
      keyring: VaultKeyringDocument;
    };

async function fetchUserKeyring(uid: string): Promise<VaultKeyringDocument | null> {
  try {
    const snap = await getDoc(doc(db, 'vaultKeyrings', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: String(data.ownerId || ''),
      ownerEmailHash: String(data.ownerEmailHash || ''),
      wrappedKeyBase64: String(data.wrappedKeyBase64 || ''),
      keyIvHex: String(data.keyIvHex || ''),
      keySaltHex: String(data.keySaltHex || ''),
      recoveryWrappedKeyBase64: String(data.recoveryWrappedKeyBase64 || ''),
      recoveryIvHex: String(data.recoveryIvHex || ''),
      recoverySaltHex: String(data.recoverySaltHex || ''),
      keyVersion: Number(data.keyVersion) || 1,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `vaultKeyrings/${uid}`);
  }
}

/**
 * Initializes a brand-new random 256-bit Master Vault Key for the user, wraps it
 * with BOTH their login password and a one-time 24-char Recovery Key, stores only
 * the wrapped ciphertexts in strictly owner-only `vaultKeyrings/{uid}`, and caches
 * a non-extractable CryptoKey for zero-prompt uploads and viewing.
 */
async function createAndPersistNewKeyring(params: {
  user: User;
  loginPassword: string;
  rememberOnDevice: boolean;
  keyVersion?: number;
  overwriteExisting?: boolean;
}): Promise<{
  key: CryptoKey;
  keyVersion: number;
  oneTimeRecoveryKey: string;
}> {
  if (!params.user.email || !params.user.emailVerified) {
    throw new Error('Verify your email first to initialize your encrypted vault.');
  }

  const rawMasterBytes = generateMasterKeyBytes();
  const oneTimeRecoveryKey = generateRecoveryKey();
  const keyVersion = params.keyVersion ?? 1;

  try {
    const [passwordWrap, recoveryWrap, ownerEmailHash] = await Promise.all([
      wrapMasterKeyBytesWithSecret({
        rawMasterKeyBytes: rawMasterBytes,
        secret: params.loginPassword,
        email: params.user.email,
        uid: params.user.uid,
        purpose: 'password',
      }),
      wrapMasterKeyBytesWithSecret({
        rawMasterKeyBytes: rawMasterBytes,
        secret: oneTimeRecoveryKey,
        email: params.user.email,
        uid: params.user.uid,
        purpose: 'recovery',
      }),
      hashOwnerEmail(params.user.email),
    ]);

    const ref = doc(db, 'vaultKeyrings', params.user.uid);
    if (params.overwriteExisting) {
      await updateDoc(ref, {
        wrappedKeyBase64: passwordWrap.wrappedKeyBase64,
        keyIvHex: passwordWrap.ivHex,
        keySaltHex: passwordWrap.saltHex,
        recoveryWrappedKeyBase64: recoveryWrap.wrappedKeyBase64,
        recoveryIvHex: recoveryWrap.ivHex,
        recoverySaltHex: recoveryWrap.saltHex,
        keyVersion,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: params.user.uid,
        ownerEmailHash,
        wrappedKeyBase64: passwordWrap.wrappedKeyBase64,
        keyIvHex: passwordWrap.ivHex,
        keySaltHex: passwordWrap.saltHex,
        recoveryWrappedKeyBase64: recoveryWrap.wrappedKeyBase64,
        recoveryIvHex: recoveryWrap.ivHex,
        recoverySaltHex: recoveryWrap.saltHex,
        keyVersion,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const nonExtractableKey = await importMasterVaultKey(rawMasterBytes, false);
    await setActiveVaultKey({
      uid: params.user.uid,
      key: nonExtractableKey,
      keyVersion,
      rememberOnDevice: params.rememberOnDevice,
    });

    return {
      key: nonExtractableKey,
      keyVersion,
      oneTimeRecoveryKey,
    };
  } finally {
    // Zero out raw master key bytes from memory immediately
    rawMasterBytes.fill(0);
  }
}

/**
 * Called right after login (or after email verification completes).
 * - If no keyring exists yet in Firestore, creates one transparently using the login password
 *   and returns the one-time Recovery Key so the student can save a backup.
 * - If a keyring exists, unwraps the Master Vault Key with the login password.
 * - If unwrap fails (meaning the user reset a forgotten password via email), returns
 *   `status: 'needs_recovery'` so the UI can recover the existing Master Key using
 *   their Recovery Key or previous password without losing saved PDFs/answers.
 */
export async function unlockOrInitializeVaultWithPassword(params: {
  user: User;
  loginPassword: string;
  rememberOnDevice: boolean;
}): Promise<VaultUnlockResult> {
  if (!params.user.email || !params.user.emailVerified) {
    throw new Error('Please verify your email address before unlocking your encrypted vault.');
  }

  const existing = await fetchUserKeyring(params.user.uid);
  if (!existing) {
    const created = await createAndPersistNewKeyring({
      user: params.user,
      loginPassword: params.loginPassword,
      rememberOnDevice: params.rememberOnDevice,
      keyVersion: 1,
      overwriteExisting: false,
    });
    return {
      status: 'unlocked',
      key: created.key,
      keyVersion: created.keyVersion,
      createdNewKeyring: true,
      oneTimeRecoveryKey: created.oneTimeRecoveryKey,
    };
  }

  try {
    const rawMasterBytes = await unwrapMasterKeyBytesWithSecret({
      wrappedKeyBase64: existing.wrappedKeyBase64,
      ivHex: existing.keyIvHex,
      saltHex: existing.keySaltHex,
      secret: params.loginPassword,
      email: params.user.email,
      uid: params.user.uid,
      purpose: 'password',
    });

    try {
      const nonExtractableKey = await importMasterVaultKey(rawMasterBytes, false);
      await setActiveVaultKey({
        uid: params.user.uid,
        key: nonExtractableKey,
        keyVersion: existing.keyVersion,
        rememberOnDevice: params.rememberOnDevice,
      });
      return {
        status: 'unlocked',
        key: nonExtractableKey,
        keyVersion: existing.keyVersion,
        createdNewKeyring: false,
      };
    } finally {
      rawMasterBytes.fill(0);
    }
  } catch {
    // Password was changed outside the app (via Forgot Password email reset link)
    return {
      status: 'needs_recovery',
      keyring: existing,
    };
  }
}

/**
 * Attempts to restore the non-extractable CryptoKey from memory or IndexedDB
 * (when "Remember me on this device" was enabled) and checks whether the
 * Firestore keyring version still matches.
 */
export async function tryRestoreSessionVaultKey(user: User): Promise<{
  status: 'unlocked' | 'locked' | 'no_keyring';
  key?: CryptoKey;
  source?: 'memory' | 'indexeddb';
}> {
  if (!user.emailVerified) {
    return { status: 'locked' };
  }

  const cached = await getActiveVaultKey(user.uid);
  const existing = await fetchUserKeyring(user.uid);

  if (!existing) {
    if (cached) {
      await clearPersistedVaultKey(user.uid);
    }
    return { status: 'no_keyring' };
  }

  if (cached && cached.keyVersion === existing.keyVersion) {
    return {
      status: 'unlocked',
      key: cached.key,
      source: cached.source,
    };
  }

  if (cached && cached.keyVersion !== existing.keyVersion) {
    await clearPersistedVaultKey(user.uid);
  }

  return { status: 'locked' };
}

/**
 * After a Forgot Password reset, recovers the user's original Master Vault Key
 * using either their One-Time Recovery Key OR their previous password, then
 * re-wraps it with their NEW login password so all old answers/PDFs/images open
 * seamlessly on future logins.
 */
export async function recoverAndRewrapVaultKey(params: {
  user: User;
  recoveryMode: 'recovery_key' | 'previous_password';
  recoverySecret: string;
  newLoginPassword: string;
  rememberOnDevice: boolean;
}): Promise<{ key: CryptoKey; keyVersion: number }> {
  if (!params.user.email || !params.user.emailVerified) {
    throw new Error('Verified email is required to recover your vault.');
  }

  const existing = await fetchUserKeyring(params.user.uid);
  if (!existing) {
    throw new Error('No existing vault keyring was found for this account.');
  }

  const rawMasterBytes = await unwrapMasterKeyBytesWithSecret(
    params.recoveryMode === 'recovery_key'
      ? {
          wrappedKeyBase64: existing.recoveryWrappedKeyBase64,
          ivHex: existing.recoveryIvHex,
          saltHex: existing.recoverySaltHex,
          secret: params.recoverySecret,
          email: params.user.email,
          uid: params.user.uid,
          purpose: 'recovery',
        }
      : {
          wrappedKeyBase64: existing.wrappedKeyBase64,
          ivHex: existing.keyIvHex,
          saltHex: existing.keySaltHex,
          secret: params.recoverySecret,
          email: params.user.email,
          uid: params.user.uid,
          purpose: 'password',
        },
  );

  try {
    const rewrapped = await wrapMasterKeyBytesWithSecret({
      rawMasterKeyBytes: rawMasterBytes,
      secret: params.newLoginPassword,
      email: params.user.email,
      uid: params.user.uid,
      purpose: 'password',
    });

    try {
      await updateDoc(doc(db, 'vaultKeyrings', params.user.uid), {
        wrappedKeyBase64: rewrapped.wrappedKeyBase64,
        keyIvHex: rewrapped.ivHex,
        keySaltHex: rewrapped.saltHex,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `vaultKeyrings/${params.user.uid}`);
    }

    const nonExtractableKey = await importMasterVaultKey(rawMasterBytes, false);
    await setActiveVaultKey({
      uid: params.user.uid,
      key: nonExtractableKey,
      keyVersion: existing.keyVersion,
      rememberOnDevice: params.rememberOnDevice,
    });

    return { key: nonExtractableKey, keyVersion: existing.keyVersion };
  } finally {
    rawMasterBytes.fill(0);
  }
}

/**
 * Re-wraps the existing Master Vault Key with a brand-new password during an
 * in-app Change Password flow. Preserves 100% of existing encrypted files.
 */
export async function rewrapVaultKeyForPasswordChange(params: {
  user: User;
  currentPassword: string;
  newPassword: string;
  rememberOnDevice: boolean;
}): Promise<{ key: CryptoKey; keyVersion: number }> {
  const existing = await fetchUserKeyring(params.user.uid);
  if (!existing) {
    const created = await createAndPersistNewKeyring({
      user: params.user,
      loginPassword: params.newPassword,
      rememberOnDevice: params.rememberOnDevice,
      keyVersion: 1,
      overwriteExisting: false,
    });
    return { key: created.key, keyVersion: created.keyVersion };
  }

  return recoverAndRewrapVaultKey({
    user: params.user,
    recoveryMode: 'previous_password',
    recoverySecret: params.currentPassword,
    newLoginPassword: params.newPassword,
    rememberOnDevice: params.rememberOnDevice,
  });
}

/**
 * Last-resort option when a student forgot their password AND lost their Recovery Key:
 * generates a brand-new Master Vault Key wrapped with their new login password.
 * Old entries encrypted with the previous key remain unreadable (zero-knowledge guarantee),
 * while all new uploads work immediately.
 */
export async function resetVaultWithFreshMasterKey(params: {
  user: User;
  newLoginPassword: string;
  rememberOnDevice: boolean;
}): Promise<{ key: CryptoKey; keyVersion: number; oneTimeRecoveryKey: string }> {
  const existing = await fetchUserKeyring(params.user.uid);
  const nextVersion = existing ? existing.keyVersion + 1 : 1;
  return createAndPersistNewKeyring({
    user: params.user,
    loginPassword: params.newLoginPassword,
    rememberOnDevice: params.rememberOnDevice,
    keyVersion: nextVersion,
    overwriteExisting: Boolean(existing),
  });
}
