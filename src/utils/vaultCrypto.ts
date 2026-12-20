/**
 * Zero-Knowledge Client-Side Encryption Engine (AES-256-GCM + PBKDF2-SHA256)
 *
 * Every descriptive submission, typed answer, AI evaluation, uploaded PDF, and
 * handwritten page image is encrypted strictly in the student's browser BEFORE
 * touching Firestore.
 *
 * The key is derived from:
 *   1) Student's personal Vault Passphrase (never persisted to Firestore or server)
 *   2) Normalized verified email ID + Firebase UID + per-entry 16-byte random salt
 * And AES-256-GCM Additional Authenticated Data (AAD) cryptographically binds the
 * ciphertext to the exact email ID, UID, and submission ID—so neither other users
 * nor the database admin can decrypt or view files in recognizable format.
 */

export const VAULT_ENCRYPTION_ALGO = 'AES-256-GCM-PBKDF2' as const;
export const VAULT_PBKDF2_ITERATIONS = 250_000;
export const MAX_CIPHER_CHUNK_CHARS = 360_000; // Well under 450 KB Firestore rule cap & 1 MiB doc limit
export const MAX_CHUNKS_PER_ATTACHMENT = 12;

function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('Browser Web Crypto API is unavailable. Use HTTPS or localhost to access the encrypted vault.');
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
    return 'Vault passphrase must be at least 6 characters long.';
  }
  if (trimmed.length > 128) {
    return 'Vault passphrase must be 128 characters or fewer.';
  }
  return null;
}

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

  // Bind salt cryptographically to this exact email + UID + per-document random salt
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
      'Unable to decrypt this vault entry. Check that your Vault Passphrase matches the one used when saving.',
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
      'Attachment decryption failed. Only the owning email account with the correct Vault Passphrase can open this file.',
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
