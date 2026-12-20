import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptBytesFromVault,
  decryptJsonFromVault,
  deriveVaultAesKey,
  encryptBytesForVault,
  encryptJsonForVault,
  generateRandomHex,
  hashOwnerEmail,
  reassembleCipherChunks,
  splitCipherBase64IntoChunks,
  validateVaultPassphrase,
} from './vaultCrypto.ts';

test('validateVaultPassphrase enforces safe length boundaries', () => {
  assert.notEqual(validateVaultPassphrase('12345'), null);
  assert.equal(validateVaultPassphrase('my-ca-vault-2026'), null);
  assert.notEqual(validateVaultPassphrase('x'.repeat(130)), null);
});

test('AES-256-GCM JSON encryption round-trips for owner and blocks wrong passphrase or admin email', async () => {
  const saltHex = generateRandomHex(16);
  const ownerEmail = 'student@example.com';
  const ownerUid = 'uid-student-01';
  const submissionId = 'sub-fr-001';

  const ownerKey = await deriveVaultAesKey({
    passphrase: 'CAFinal#Vault99',
    email: ownerEmail,
    uid: ownerUid,
    saltHex,
  });

  const secretPayload = {
    questionTitle: 'Ind AS 116 Sale & Leaseback',
    typedAnswer: 'ROU Asset = 42.23 lakh; Gain = 11.84 lakh',
    score: 7.5,
  };

  const encrypted = await encryptJsonForVault({
    data: secretPayload,
    key: ownerKey,
    email: ownerEmail,
    uid: ownerUid,
    submissionId,
  });

  // Ciphertext must not leak plaintext strings
  assert.equal(encrypted.cipherBase64.includes('42.23'), false);
  assert.equal(encrypted.cipherBase64.includes('Leaseback'), false);

  // Owner with correct passphrase + email + UID decrypts cleanly
  const decrypted = await decryptJsonFromVault<typeof secretPayload>({
    cipherBase64: encrypted.cipherBase64,
    ivHex: encrypted.ivHex,
    key: ownerKey,
    email: ownerEmail,
    uid: ownerUid,
    submissionId,
  });
  assert.deepEqual(decrypted, secretPayload);

  // Wrong passphrase MUST fail
  const wrongPassKey = await deriveVaultAesKey({
    passphrase: 'WrongPassphrase1',
    email: ownerEmail,
    uid: ownerUid,
    saltHex,
  });
  await assert.rejects(() =>
    decryptJsonFromVault({
      cipherBase64: encrypted.cipherBase64,
      ivHex: encrypted.ivHex,
      key: wrongPassKey,
      email: ownerEmail,
      uid: ownerUid,
      submissionId,
    }),
  );

  // Admin email with even the same passphrase MUST fail (salt + AAD email binding)
  const adminKey = await deriveVaultAesKey({
    passphrase: 'CAFinal#Vault99',
    email: 'anshj0762@gmail.com',
    uid: 'uid-admin-99',
    saltHex,
  });
  await assert.rejects(() =>
    decryptJsonFromVault({
      cipherBase64: encrypted.cipherBase64,
      ivHex: encrypted.ivHex,
      key: adminKey,
      email: 'anshj0762@gmail.com',
      uid: 'uid-admin-99',
      submissionId,
    }),
  );
});

test('binary PDF/image encryption + chunk splitting & reassembly preserves exact bytes', async () => {
  const saltHex = generateRandomHex(16);
  const ownerEmail = 'aspirant@example.com';
  const ownerUid = 'uid-asp-7';
  const submissionId = 'sub-img-01';

  const key = await deriveVaultAesKey({
    passphrase: 'SecretStudyKey!',
    email: ownerEmail,
    uid: ownerUid,
    saltHex,
  });

  // Synthetic binary payload (e.g., handwritten JPEG / PDF bytes)
  const rawBytes = new Uint8Array(12000);
  for (let i = 0; i < rawBytes.length; i++) {
    rawBytes[i] = (i * 37 + 13) % 256;
  }

  const encrypted = await encryptBytesForVault({
    bytes: rawBytes,
    key,
    email: ownerEmail,
    uid: ownerUid,
    submissionId,
    attachmentIndex: 0,
  });

  const chunks = splitCipherBase64IntoChunks(encrypted.cipherBase64, 4000);
  assert.ok(chunks.length >= 4);

  const reassembled = reassembleCipherChunks(
    chunks
      .map((cipherData, chunkIndex) => ({
        chunkIndex,
        totalChunks: chunks.length,
        cipherData,
      }))
      .reverse(), // ensure order-independent reassembly works
  );

  const decrypted = await decryptBytesFromVault({
    cipherBase64: reassembled,
    ivHex: encrypted.ivHex,
    key,
    email: ownerEmail,
    uid: ownerUid,
    submissionId,
    attachmentIndex: 0,
  });

  assert.deepEqual(decrypted, rawBytes);

  const emailHash = await hashOwnerEmail('  ASPIRANT@Example.com ');
  assert.equal(emailHash.length, 64);
  assert.match(emailHash, /^[a-f0-9]{64}$/);
});
