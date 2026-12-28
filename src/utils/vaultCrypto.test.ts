import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptBytesFromVault,
  decryptJsonFromVault,
  deriveVaultAesKey,
  encryptBytesForVault,
  encryptJsonForVault,
  generateMasterKeyBytes,
  generateRandomHex,
  generateRecoveryKey,
  hashOwnerEmail,
  importMasterVaultKey,
  reassembleCipherChunks,
  splitCipherBase64IntoChunks,
  unwrapMasterKeyBytesWithSecret,
  validateVaultPassphrase,
  wrapMasterKeyBytesWithSecret,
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

test('Master Vault Key wraps with password & recovery key, survives password change/reset, and rejects wrong secrets', async () => {
  const email = 'ca.aspirant@example.com';
  const uid = 'uid-master-01';
  const originalPassword = 'Strong#LoginPass2026!';
  const newPassword = 'Rotated#NewPass2027!';
  const recoveryKey = generateRecoveryKey();

  assert.match(recoveryKey, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){5}$/);

  const rawMaster = generateMasterKeyBytes();
  assert.equal(rawMaster.byteLength, 32);

  // Wrap with both password and one-time Recovery Key (use lower iterations in test for speed)
  const passWrap = await wrapMasterKeyBytesWithSecret({
    rawMasterKeyBytes: rawMaster,
    secret: originalPassword,
    email,
    uid,
    purpose: 'password',
    iterations: 10_000,
  });

  const recWrap = await wrapMasterKeyBytesWithSecret({
    rawMasterKeyBytes: rawMaster,
    secret: recoveryKey,
    email,
    uid,
    purpose: 'recovery',
    iterations: 10_000,
  });

  // Encrypt an answer using the non-extractable Master Vault Key
  const nonExtractableKey = await importMasterVaultKey(rawMaster, false);
  assert.equal(nonExtractableKey.extractable, false);

  const encryptedAnswer = await encryptJsonForVault({
    data: { answer: 'Ind AS 103 Goodwill = 14.5 Cr' },
    key: nonExtractableKey,
    email,
    uid,
    submissionId: 'vault_wrapped_01',
  });

  // Unwrap with original password -> must match raw master bytes
  const unwrappedByPass = await unwrapMasterKeyBytesWithSecret({
    wrappedKeyBase64: passWrap.wrappedKeyBase64,
    ivHex: passWrap.ivHex,
    saltHex: passWrap.saltHex,
    secret: originalPassword,
    email,
    uid,
    purpose: 'password',
    iterations: 10_000,
  });
  assert.deepEqual(unwrappedByPass, rawMaster);

  // Wrong password MUST fail
  await assert.rejects(() =>
    unwrapMasterKeyBytesWithSecret({
      wrappedKeyBase64: passWrap.wrappedKeyBase64,
      ivHex: passWrap.ivHex,
      saltHex: passWrap.saltHex,
      secret: 'Wrong#Password2026!',
      email,
      uid,
      purpose: 'password',
      iterations: 10_000,
    }),
  );

  // Simulate Forgot Password reset -> unwrap with Recovery Key (even with lowercase/spaces) and re-wrap with new password
  const recoveredRaw = await unwrapMasterKeyBytesWithSecret({
    wrappedKeyBase64: recWrap.wrappedKeyBase64,
    ivHex: recWrap.ivHex,
    saltHex: recWrap.saltHex,
    secret: `  ${recoveryKey.toLowerCase()} `,
    email,
    uid,
    purpose: 'recovery',
    iterations: 10_000,
  });
  assert.deepEqual(recoveredRaw, rawMaster);

  const rewrapped = await wrapMasterKeyBytesWithSecret({
    rawMasterKeyBytes: recoveredRaw,
    secret: newPassword,
    email,
    uid,
    purpose: 'password',
    iterations: 10_000,
  });

  const unwrappedAfterReset = await unwrapMasterKeyBytesWithSecret({
    wrappedKeyBase64: rewrapped.wrappedKeyBase64,
    ivHex: rewrapped.ivHex,
    saltHex: rewrapped.saltHex,
    secret: newPassword,
    email,
    uid,
    purpose: 'password',
    iterations: 10_000,
  });

  const restoredKey = await importMasterVaultKey(unwrappedAfterReset, false);
  const decrypted = await decryptJsonFromVault<{ answer: string }>({
    cipherBase64: encryptedAnswer.cipherBase64,
    ivHex: encryptedAnswer.ivHex,
    key: restoredKey,
    email,
    uid,
    submissionId: 'vault_wrapped_01',
  });
  assert.equal(decrypted.answer, 'Ind AS 103 Goodwill = 14.5 Cr');
});
