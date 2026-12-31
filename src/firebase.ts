import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { clearPersistedVaultKey } from './utils/vaultKeyStore';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const ADMIN_EMAIL = 'anshj0762@gmail.com';
const REMEMBER_PREF_KEY = 'ca_final_hub_remember_me_pref';

export function isAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === ADMIN_EMAIL;
}

export function getRememberMePreference(): boolean {
  try {
    return window.localStorage.getItem(REMEMBER_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setRememberMePreference(remember: boolean): void {
  try {
    window.localStorage.setItem(REMEMBER_PREF_KEY, remember ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. If you previously signed in with Google using this email, use "Forgot password?" once to set a password for your account.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in with your password—or if you previously signed in with Google, use "Forgot password?" to set a password while keeping all your data.';
    case 'auth/weak-password':
      return 'Password is too weak. Please meet all strong password requirements.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again or reset your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact the administrator.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console. Enable Authentication → Sign-in method → Email/Password in your Firebase project.';
    case 'auth/network-request-failed':
      return 'Network error while reaching Firebase Auth. Check your connection and try again.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign out and sign in again before changing your password.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please check your credentials and try again.';
  }
}

/**
 * Mandatory Email & Password Sign-In with explicit Remember-Me persistence.
 */
export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  setRememberMePreference(params.rememberMe);
  try {
    await setPersistence(
      auth,
      params.rememberMe ? browserLocalPersistence : browserSessionPersistence,
    );
    const result = await signInWithEmailAndPassword(auth, normalizedEmail, params.password);
    return result.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Mandatory Email & Password Account Creation.
 * Immediately dispatches Firebase's free-tier email verification link so the
 * user's JWT obtains `email_verified: true` required by Firestore rules and AI API.
 */
export async function signUpWithEmailPassword(params: {
  email: string;
  password: string;
  displayName: string;
  rememberMe: boolean;
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanName = params.displayName.trim().slice(0, 60);
  setRememberMePreference(params.rememberMe);
  try {
    await setPersistence(
      auth,
      params.rememberMe ? browserLocalPersistence : browserSessionPersistence,
    );
    const result = await createUserWithEmailAndPassword(auth, normalizedEmail, params.password);
    if (cleanName) {
      await updateProfile(result.user, { displayName: cleanName });
    }
    await sendEmailVerification(result.user);
    return result.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Sends Firebase's free-tier password reset link email.
 * Also works seamlessly for legacy Google-only accounts to attach a password credential
 * while keeping the same Firebase UID, data, and admin privileges.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('Please enter your account email address first.');
  }
  try {
    await sendPasswordResetEmail(auth, normalizedEmail);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function resendVerificationEmail(user: User): Promise<void> {
  try {
    await sendEmailVerification(user);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Reloads user state and forces an ID token refresh so `emailVerified` and
 * the JWT `email_verified` claim update immediately after clicking the link.
 */
export async function refreshEmailVerification(user: User): Promise<boolean> {
  await user.reload();
  await user.getIdToken(true);
  return Boolean(auth.currentUser?.emailVerified);
}

/**
 * Re-authenticates the signed-in user with their current password and updates
 * their Firebase Auth password.
 */
export async function changeFirebaseAccountPassword(params: {
  user: User;
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  if (!params.user.email) {
    throw new Error('Account email is missing.');
  }
  try {
    const credential = EmailAuthProvider.credential(params.user.email, params.currentPassword);
    await reauthenticateWithCredential(params.user, credential);
    await updatePassword(params.user, params.newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function reauthenticateWithCurrentPassword(
  user: User,
  currentPassword: string,
): Promise<void> {
  if (!user.email) {
    throw new Error('Account email is missing.');
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function deleteFirebaseAuthAccount(user: User): Promise<void> {
  try {
    await deleteUser(user);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function signOutCommunity(): Promise<void> {
  const uid = auth.currentUser?.uid;
  await clearPersistedVaultKey(uid);
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
