import { collection, deleteDoc, doc, getDocs, limit, query, where } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  deleteFirebaseAuthAccount,
  reauthenticateWithCurrentPassword,
} from '../firebase';
import { clearPersistedVaultKey } from '../utils/vaultKeyStore';
import { deleteEncryptedVaultEntry, listEncryptedVaultEntries } from './descriptiveService';

export interface AccountDeletionSummary {
  deletedVaultEntries: number;
  deletedQuizAttempts: number;
  deletedPendingReports: number;
}

function clearLocalBrowserDataForAccount(): void {
  if (typeof window === 'undefined') return;
  try {
    const localKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('ca_final_')) {
        localKeys.push(key);
      }
    }
    localKeys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Ignore storage cleanup errors in restricted browsing modes
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore sessionStorage cleanup errors
  }
}

/**
 * Permanently erases a user's encrypted vault entries + binary chunks, MCQ attempts,
 * pending question reports, wrapped vault keyring, local device keys/drafts, and
 * Firebase Auth account. Re-authenticates with the current password first so an
 * invalid password never deletes any data.
 */
export async function deleteAccountAndAllUserData(params: {
  user: User;
  currentPassword: string;
}): Promise<AccountDeletionSummary> {
  const { user, currentPassword } = params;

  // 1. Verify account ownership before deleting a single record
  await reauthenticateWithCurrentPassword(user, currentPassword);

  let deletedVaultEntries = 0;
  let deletedQuizAttempts = 0;
  let deletedPendingReports = 0;

  // 2. Permanently erase all encrypted descriptive submissions & their binary chunks
  for (let pass = 0; pass < 10; pass++) {
    const entries = await listEncryptedVaultEntries(user);
    if (entries.length === 0) break;
    for (const entry of entries) {
      await deleteEncryptedVaultEntry(entry.id, user);
      deletedVaultEntries += 1;
    }
    if (entries.length < 200) break;
  }

  // 3. Permanently erase all private MCQ quiz attempts & drafts
  for (let pass = 0; pass < 10; pass++) {
    const attemptsSnap = await getDocs(
      query(collection(db, 'quizAttempts'), where('userId', '==', user.uid), limit(200)),
    );
    if (attemptsSnap.empty) break;
    await Promise.all(
      attemptsSnap.docs.map((attemptDoc) => deleteDoc(doc(db, 'quizAttempts', attemptDoc.id))),
    );
    deletedQuizAttempts += attemptsSnap.size;
    if (attemptsSnap.size < 200) break;
  }

  // 4. Permanently erase pending student question reports owned by this user
  try {
    const reportsSnap = await getDocs(
      query(collection(db, 'quizQuestionReports'), where('reporterId', '==', user.uid), limit(200)),
    );
    const pendingDocs = reportsSnap.docs.filter((d) => d.data()?.status === 'pending');
    await Promise.all(
      pendingDocs.map((reportDoc) => deleteDoc(doc(db, 'quizQuestionReports', reportDoc.id))),
    );
    deletedPendingReports = pendingDocs.length;
  } catch {
    // Non-blocking if user has no reports
  }

  // 5. Permanently delete the user's wrapped vault keyring document (if present)
  try {
    await deleteDoc(doc(db, 'vaultKeyrings', user.uid));
  } catch {
    // Ignore if user never initialized a keyring or doc does not exist
  }

  // 6. Wipe local non-extractable IndexedDB key + local browser drafts/prefs
  await clearPersistedVaultKey(user.uid);
  clearLocalBrowserDataForAccount();

  // 7. Permanently delete the Firebase Authentication user account
  await deleteFirebaseAuthAccount(user);

  return {
    deletedVaultEntries,
    deletedQuizAttempts,
    deletedPendingReports,
  };
}
