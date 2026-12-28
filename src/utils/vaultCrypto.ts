/**
 * Zero-Knowledge Client-Side Encryption Engine (AES-256-GCM + PBKDF2-SHA256)
 *
 * Supports two modes:
 * 1) `AES-256-GCM-WRAPPED` (Current default):
 *    - Each user gets a random 256-bit Master Vault Key generated in their browser.
 *    - The Master Vault Key is wrapped with PBKDF2-SHA256(loginPassword, email, uid, salt)
 *      AND wrapped separately with a one-time 24-character Recovery Key.
 *    - Only the wrapped ciphertexts are stored in strictly owner-only `vaultKeyrings/{uid}`.
 *    - On sign-in, the browser unwraps the Master Vault Key once into a non-extractable
 *      Web Crypto `CryptoKey`, allowing automatic encryption/decryption of answers, PDFs,
 *      and handwritten images with zero repeated password prompts.
 *    - Changing password or resetting via Recovery Key re-wraps the same Master Vault Key
 *      so previously saved answers and files remain 100% readable.
 *
 * 2) `AES-256-GCM-PBKDF2` (Legacy backward compatibility):
 *    - Directly derives an AES-256-GCM key per entry from a manual vault passphrase.
 *    - Kept intact so any pre-migration vault records can still be decrypted.
 */

export const VAULT_ENCRYPTION_ALGO = 'AES-256-GCM-WRAPPED' as const;
export const LEGACY_VAULT_ENCRYPTION_ALGO = 'AES-256-GCM-PBKDF2' as const;
export type VaultEncryptionAlgo =
  | typeof VAULT_ENCRYPTION_ALGO
  | typeof LEGACY_VAULT_ENCRYPTION_ALGO;

export const VAULT_PBKDF2_ITERATIONS = 250_000;
export const MAX_CIPHER_CHUNK_CHARS = 360_000; // Well under 450 KB Firestore rule cap & 1 MiB doc limit
export const MAX_CHUNKS_PER_ATTACHMENT = 12;

// Unambiguous Crockford-like base32 alphabet (no 0/O, 1/I/L)
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error(
      'Browser Web Crypto API is unavailable. Use HTTPS or localhost to access the encrypted vault.',
    );
  }
  return cryptoObj.subtle;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^[a-f0-9]+$/i.test(hex) || hex.length % 2 !== 0) {
    throw new Error('Invalid hexadecimal encoding.');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateRandomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function sha256Hex(value: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const data = new TextEncoder().encode(value);
  const digest = await subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashOwnerEmail(email: string): Promise<string> {
  return sha256Hex(email.trim().toLowerCase());
}

export function validateVaultPassphrase(passphrase: string): string | null {
  const trimmed = passphrase.trim();
  if (trimmed.length < 6) {
    return 'Vault passkey must be at least 6 characters long.';
  }
  if (trimmed.length > 128) {
    return 'Vault passkey must be 128 characters or fewer.';
  }
  return null;
}

/**
 * Generates a high-entropy 24-character Recovery Key formatted as 6 groups of 4
 * (e.g. `K7M9-P4X2-R8W3-V5N6-H2Q9-J4T8`, ~120 bits of entropy).
 */
export function generateRecoveryKey(): string {
  const totalChars = 24;
  const randomBytes = new Uint8Array(totalChars * 2);
  globalThis.crypto.getRandomValues(randomBytes);
  const chars: string[] = [];
  let idx = 0;
  while (chars.length < totalChars && idx < randomBytes.length) {
    // 31 chars in alphabet -> 31 * 8 = 248 max unbiased value
    const val = randomBytes[idx++];
    if (val < 248) {
      chars.push(RECOVERY_ALPHABET[val % RECOVERY_ALPHABET.length]);
    }
  }
  while (chars.length < totalChars) {
    const extra = new Uint8Array(1);
    globalThis.crypto.getRandomValues(extra);
    if (extra[0] < 248) {
      chars.push(RECOVERY_ALPHABET[extra[0] % RECOVERY_ALPHABET.length]);
    }
  }
  const groups: string[] = [];
  for (let i = 0; i < totalChars; i += 4) {
    groups.push(chars.slice(i, i + 4).join(''));
  }
  return groups.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Generates raw 256-bit random bytes for a brand-new Master Vault Key.
 */
export function generateMasterKeyBytes(): Uint8Array {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return raw;
}

/**
 * Imports raw 32-byte key material into a Web Crypto AES-256-GCM key.
 * Pass `extractable: false` whenever storing in memory or IndexedDB so JS
 * cannot read raw key bytes back out.
 */
export async function importMasterVaultKey(
  rawKeyBytes: Uint8Array,
  extractable = false,
): Promise<CryptoKey> {
  if (rawKeyBytes.byteLength !== 32) {
    throw new Error('Master Vault Key must be exactly 256 bits (32 bytes).');
  }
  const subtle = getSubtleCrypto();
  return subtle.importKey(
    'raw',
    rawKeyBytes as BufferSource,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

async function deriveKeyWrappingKey(params: {
  secret: string;
  email: string;
  uid: string;
  saltHex: string;
  purpose: 'password' | 'recovery';
  iterations?: number;
}): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedSecret =
    params.purpose === 'recovery' ? normalizeRecoveryKey(params.secret) : params.secret;

  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(normalizedSecret),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  const boundSalt = encoder.encode(
    `CA_FINAL_KEYRING_V2:${params.purpose}:${normalizedEmail}:${params.uid}:${params.saltHex}`,
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: boundSalt,
      iterations: params.iterations ?? VAULT_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function buildKeyringAad(email: string, uid: string, purpose: 'password' | 'recovery'): Uint8Array {
  return new TextEncoder().encode(
    `CA_FINAL_KEYRING_AAD_V2|${purpose}|${email.trim().toLowerCase()}|${uid}`,
  );
}

/**
 * Wraps raw 32-byte Master Vault Key bytes using a secret (login password or Recovery Key).
 */
export async function wrapMasterKeyBytesWithSecret(params: {
  rawMasterKeyBytes: Uint8Array;
  secret: string;
  email: string;
  uid: string;
  purpose: 'password' | 'recovery';
  iterations?: number;
}): Promise<{
  wrappedKeyBase64: string;
  ivHex: string;
  saltHex: string;
}> {
  const subtle = getSubtleCrypto();
  const saltHex = generateRandomHex(16);
  const ivHex = generateRandomHex(12);
  const wrappingKey = await deriveKeyWrappingKey({
    secret: params.secret,
    email: params.email,
    uid: params.uid,
    saltHex,
    purpose: params.purpose,
    iterations: params.iterations,
  });

  const cipherBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: hexToBytes(ivHex) as BufferSource,
      additionalData: buildKeyringAad(params.email, params.uid, params.purpose) as BufferSource,
    },
    wrappingKey,
    params.rawMasterKeyBytes as BufferSource,
  );

  return {
    wrappedKeyBase64: bytesToBase64(new Uint8Array(cipherBuf)),
    ivHex,
    saltHex,
  };
}

/**
 * Unwraps the raw 32-byte Master Vault Key bytes using a secret (login password or Recovery Key).
 */
export async function unwrapMasterKeyBytesWithSecret(params: {
  wrappedKeyBase64: string;
  ivHex: string;
  saltHex: string;
  secret: string;
  email: string;
  uid: string;
  purpose: 'password' | 'recovery';
  iterations?: number;
}): Promise<Uint8Array> {
  const subtle = getSubtleCrypto();
  const wrappingKey = await deriveKeyWrappingKey({
    secret: params.secret,
    email: params.email,
    uid: params.uid,
    saltHex: params.saltHex,
    purpose: params.purpose,
    iterations: params.iterations,
  });

  try {
    const plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: hexToBytes(params.ivHex) as BufferSource,
        additionalData: buildKeyringAad(params.email, params.uid, params.purpose) as BufferSource,
      },
      wrappingKey,
      base64ToBytes(params.wrappedKeyBase64) as BufferSource,
    );
    const bytes = new Uint8Array(plainBuf);
    if (bytes.byteLength !== 32) {
      throw new Error('Unexpected master key length.');
    }
    return bytes;
  } catch {
    throw new Error(
      params.purpose === 'recovery'
        ? 'That Recovery Key did not match your encrypted vault.'
        : 'Password did not match your encrypted vault keyring.',
    );
  }
}

/**
 * Legacy per-entry PBKDF2 key derivation kept strictly for decrypting
 * pre-migration `AES-256-GCM-PBKDF2` vault entries.
 */
export async function deriveVaultAesKey(params: {
  passphrase: string;
  email: string;
  uid: string;
  saltHex: string;
}): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const normalizedEmail = params.email.trim().toLowerCase();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(params.passphrase.trim()),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  const boundSalt = encoder.encode(
    `CA_FINAL_E2EE_V1:${normalizedEmail}:${params.uid}:${params.saltHex}`,
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: boundSalt,
      iterations: VAULT_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function buildAad(email: string, uid: string, submissionId: string, scope: string): Uint8Array {
  return new TextEncoder().encode(
    `${email.trim().toLowerCase()}|${uid}|${submissionId}|${scope}`,
  );
}

export async function encryptJsonForVault<T>(params: {
  data: T;
  key: CryptoKey;
  email: string;
  uid: string;
  submissionId: string;
}): Promise<{ ivHex: string; cipherBase64: string }> {
  const subtle = getSubtleCrypto();
  const ivHex = generateRandomHex(12);
  const ivBytes = hexToBytes(ivHex);
  const plainBytes = new TextEncoder().encode(JSON.stringify(params.data));
  const aad = buildAad(params.email, params.uid, params.submissionId, 'payload');

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource, additionalData: aad as BufferSource },
    params.key,
    plainBytes as BufferSource,
  );

  return {
    ivHex,
    cipherBase64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptJsonFromVault<T>(params: {
  cipherBase64: string;
  ivHex: string;
  key: CryptoKey;
  email: string;
  uid: string;
  submissionId: string;
}): Promise<T> {
  const subtle = getSubtleCrypto();
  const ivBytes = hexToBytes(params.ivHex);
  const cipherBytes = base64ToBytes(params.cipherBase64);
  const aad = buildAad(params.email, params.uid, params.submissionId, 'payload');

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource, additionalData: aad as BufferSource },
      params.key,
      cipherBytes as BufferSource,
    );
    const text = new TextDecoder().decode(plainBuf);
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      'Unable to decrypt this vault entry with your current encryption key.',
    );
  }
}

export async function encryptBytesForVault(params: {
  bytes: Uint8Array;
  key: CryptoKey;
  email: string;
  uid: string;
  submissionId: string;
  attachmentIndex: number;
}): Promise<{ ivHex: string; cipherBase64: string; cipherByteLength: number }> {
  const subtle = getSubtleCrypto();
  const ivHex = generateRandomHex(12);
  const ivBytes = hexToBytes(ivHex);
  const aad = buildAad(
    params.email,
    params.uid,
    params.submissionId,
    `att:${params.attachmentIndex}`,
  );

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource, additionalData: aad as BufferSource },
    params.key,
    params.bytes as BufferSource,
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  return {
    ivHex,
    cipherBase64: bytesToBase64(cipherBytes),
    cipherByteLength: cipherBytes.byteLength,
  };
}

export async function decryptBytesFromVault(params: {
  cipherBase64: string;
  ivHex: string;
  key: CryptoKey;
  email: string;
  uid: string;
  submissionId: string;
  attachmentIndex: number;
}): Promise<Uint8Array> {
  const subtle = getSubtleCrypto();
  const ivBytes = hexToBytes(params.ivHex);
  const cipherBytes = base64ToBytes(params.cipherBase64);
  const aad = buildAad(
    params.email,
    params.uid,
    params.submissionId,
    `att:${params.attachmentIndex}`,
  );

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource, additionalData: aad as BufferSource },
      params.key,
      cipherBytes as BufferSource,
    );
    return new Uint8Array(plainBuf);
  } catch {
    throw new Error(
      'Attachment decryption failed. Only the owning account with the matching encryption key can open this file.',
    );
  }
}

export function splitCipherBase64IntoChunks(
  cipherBase64: string,
  maxChunkChars = MAX_CIPHER_CHUNK_CHARS,
): string[] {
  if (!cipherBase64) return [];
  const chunks: string[] = [];
  for (let offset = 0; offset < cipherBase64.length; offset += maxChunkChars) {
    chunks.push(cipherBase64.slice(offset, offset + maxChunkChars));
  }
  if (chunks.length > MAX_CHUNKS_PER_ATTACHMENT) {
    throw new Error(
      'Encrypted file exceeds the free-tier vault attachment limit (~3 MB per file). Compress or split the PDF before saving.',
    );
  }
  return chunks;
}

export function reassembleCipherChunks(
  chunks: Array<{ chunkIndex: number; totalChunks: number; cipherData: string }>,
): string {
  if (chunks.length === 0) {
    throw new Error('No encrypted chunks found for this attachment.');
  }
  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const expectedTotal = sorted[0].totalChunks;
  if (sorted.length !== expectedTotal) {
    throw new Error(`Incomplete encrypted attachment (${sorted.length}/${expectedTotal} chunks).`);
  }
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].chunkIndex !== i) {
      throw new Error('Encrypted attachment chunk sequence is out of order.');
    }
  }
  return sorted.map((c) => c.cipherData).join('');
}
