import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Loader2, WifiOff } from 'lucide-react';
import { AccountSecurityModal } from './components/AccountSecurityModal';
import { AdminSuggestionsDrawer } from './components/AdminSuggestionsDrawer';
import { BackgroundAudioBar } from './components/BackgroundAudioBar';
import { ChapterSuggestionModal } from './components/ChapterSuggestionModal';
import { DescriptiveLabView } from './components/DescriptiveLabView';
import { DoubtCommunityView } from './components/DoubtCommunityView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedbackView } from './components/FeedbackView';
import { GuidedTourOverlay } from './components/GuidedTourOverlay';
import { LibraryView } from './components/LibraryView';
import { PopQuizView } from './components/PopQuizView';
import { PreLandingView } from './components/PreLandingView';
import { ProtectedViewerWindow } from './components/ProtectedViewerWindow';
import { PublicInfoPages } from './components/PublicInfoPages';
import { TopBar, type AppSection } from './components/TopBar';
import {
  EmailVerificationGate,
  RecoveryKeyBackupModal,
  VaultUnlockOrRecoveryModal,
} from './components/VaultSecurityModals';
import { WindowDock } from './components/WindowDock';
import {
  auth,
  changeFirebaseAccountPassword,
  getRememberMePreference,
  isAdminUser,
  refreshEmailVerification,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmailPassword,
  signOutCommunity,
  signUpWithEmailPassword,
} from './firebase';
import {
  DRIVE_CONFIG,
  SUBJECT_MAP,
  hasPublicDriveConfiguration,
} from './config/driveConfig';
import { buildDemoArchives } from './data/seedArchive';
import {
  loadBundledSampleDescriptiveTest,
  SEED_DESCRIPTIVE_TESTS,
} from './data/seedDescriptive';
import { loadBundledSampleQuiz, SEED_QUIZZES } from './data/seedQuizzes';
import { deleteAccountAndAllUserData } from './services/accountDeletionService';
import {
  fetchDriveArchives,
  fetchDriveDescriptiveTests,
  fetchDriveQuizzes,
} from './services/driveService';
import { getAccessToken, googleSignIn, initAuth, logoutGoogle } from './services/googleAuth';
import {
  recoverAndRewrapVaultKey,
  resetVaultWithFreshMasterKey,
  rewrapVaultKeyForPasswordChange,
  tryRestoreSessionVaultKey,
  unlockOrInitializeVaultWithPassword,
} from './services/vaultKeyringService';
import type {
  ChapterGroup,
  DescriptiveTestPaper,
  McqQuiz,
  RevisionArtifact,
  SubjectArchive,
  SubjectId,
  ViewerWindowInstance,
} from './types/archive';
import {
  advanceAudioQueue,
  clearAudioQueue,
  createInitialAudioQueueState,
  enqueueAudioTrack,
  playAudioNow,
  removeFromAudioQueue,
  reorderAudioQueue,
  selectAudioQueueIndex,
  type AudioQueueState,
} from './utils/audioQueue';
import { buildDrivePreviewUrl } from './utils/driveNormalizer';
import { forgetDeviceVaultKeyOnly } from './utils/vaultKeyStore';
import {
  markTourPageCompleted,
  readCompletedTourPages,
  resolveActiveTourContext,
  type TourPageId,
} from './utils/guidedTour';
import {
  buildPublicInfoPageUrl,
  parsePublicInfoPageParam,
  type PublicInfoPageId,
} from './utils/sitePages';
import {
  bringWindowToFront,
  buildStandaloneViewerUrl,
  openOrFocusWindow,
  parseStandaloneViewerParams,
  tileOpenWindows,
  type WindowRect,
} from './utils/windowManager';

const PRELANDING_DISMISSED_KEY = 'ca_final_hub_prelanding_seen';

function getViewportSize() {
  if (typeof window === 'undefined') return { width: 1280, height: 800 };
  return { width: window.innerWidth, height: window.innerHeight };
}

export default function App() {
  const standaloneParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return parseStandaloneViewerParams(window.location.search);
  }, []);

  const [showPreLanding, setShowPreLanding] = useState<boolean>(() => {
    if (standaloneParams) return false;
    try {
      return window.sessionStorage.getItem(PRELANDING_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const [activeInfoPage, setActiveInfoPage] = useState<PublicInfoPageId | null>(() => {
    if (typeof window === 'undefined') return null;
    return parsePublicInfoPageParam(window.location.search);
  });

  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return navigator.onLine === false;
  });

  const [activeSection, setActiveSection] = useState<AppSection>('library');
  const [archives, setArchives] = useState<SubjectArchive[]>(() => buildDemoArchives());
  const [quizzes, setQuizzes] = useState<McqQuiz[]>(SEED_QUIZZES);
  const [descriptiveTests, setDescriptiveTests] = useState<DescriptiveTestPaper[]>(
    SEED_DESCRIPTIVE_TESTS,
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(
    standaloneParams?.subjectId || 'fr',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [openWindows, setOpenWindows] = useState<ViewerWindowInstance[]>([]);
  const [standaloneOverrideId, setStandaloneOverrideId] = useState<string | null>(null);

  // Global background audio queue (default speed 1.5x, persists across tabs & open windows)
  const [audioQueueState, setAudioQueueState] = useState<AudioQueueState>(() =>
    createInitialAudioQueueState(),
  );

  // Chapter-wise private suggestions composer + admin-only on-demand inbox
  const [suggestionTarget, setSuggestionTarget] = useState<{
    chapter: ChapterGroup;
    subjectName: string;
  } | null>(null);
  const [adminSuggestionsOpen, setAdminSuggestionsOpen] = useState(false);

  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [connectedUserEmail, setConnectedUserEmail] = useState<string | null>(null);
  const [communityUser, setCommunityUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningInApp, setIsSigningInApp] = useState(false);
  const [landingAuthError, setLandingAuthError] = useState<string | null>(null);

  // Zero-knowledge Master Vault Key state (non-extractable CryptoKey held in memory / IndexedDB)
  const [activeVaultKey, setActiveVaultKey] = useState<CryptoKey | null>(null);
  const [vaultKeySource, setVaultKeySource] = useState<'memory' | 'indexeddb' | null>(null);
  const [oneTimeRecoveryKey, setOneTimeRecoveryKey] = useState<string | null>(null);
  const [vaultModalMode, setVaultModalMode] = useState<
    'session_unlock' | 'password_reset_recovery' | null
  >(null);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  // First-visit interactive guided walkthrough state (context-aware per screen, persisted per user)
  const [activeTourPage, setActiveTourPage] = useState<TourPageId | null>(null);
  const [activeTourStepId, setActiveTourStepId] = useState<string | null>(null);
  const [quizRunnerActive, setQuizRunnerActive] = useState(false);
  const [descriptiveInStudio, setDescriptiveInStudio] = useState(false);
  const [descriptiveCalcOpen, setDescriptiveCalcOpen] = useState(false);
  const [descriptiveBatchOpen, setDescriptiveBatchOpen] = useState(false);

  // Ephemeral in-memory-only refs (never persisted to storage) for smooth signup/recovery flows
  const pendingSignupPasswordRef = useRef<{ password: string; rememberMe: boolean } | null>(null);
  const pendingResetNewPasswordRef = useRef<string | null>(null);
  const postUnlockCallbackRef = useRef<((key: CryptoKey) => void) | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = useMemo(() => isAdminUser(communityUser), [communityUser]);

  const hasVisibleViewerWindow = useMemo(
    () => openWindows.some((w) => !w.isMinimized),
    [openWindows],
  );

  const currentTourPageId: TourPageId | null = useMemo(
    () =>
      resolveActiveTourContext({
        activeSection,
        hasVisibleViewerWindow,
        quizRunnerActive,
        descriptiveInStudio,
        descriptiveCalcOpen,
        descriptiveBatchOpen,
      }),
    [
      activeSection,
      hasVisibleViewerWindow,
      quizRunnerActive,
      descriptiveInStudio,
      descriptiveCalcOpen,
      descriptiveBatchOpen,
    ],
  );

  const handleCompleteOrSkipTour = useCallback(
    (pageId: TourPageId) => {
      markTourPageCompleted(
        typeof window !== 'undefined' ? window.localStorage : null,
        communityUser?.uid,
        pageId,
      );
      setActiveTourPage(null);
      setActiveTourStepId(null);
    },
    [communityUser?.uid],
  );

  const handleStartCurrentPageTour = useCallback(() => {
    if (!currentTourPageId) return;
    setActiveTourPage(currentTourPageId);
  }, [currentTourPageId]);

  const handleTourStepChange = useCallback((_pageId: TourPageId | null, stepId: string | null) => {
    setActiveTourStepId(stepId);
  }, []);

  // Auto-launch each contextual walkthrough once the first time the user opens that specific screen
  useEffect(() => {
    if (
      standaloneParams ||
      activeInfoPage !== null ||
      !authReady ||
      !communityUser ||
      !communityUser.emailVerified ||
      showPreLanding ||
      !currentTourPageId
    ) {
      return;
    }
    if (
      securityModalOpen ||
      vaultModalMode !== null ||
      Boolean(oneTimeRecoveryKey) ||
      Boolean(suggestionTarget) ||
      adminSuggestionsOpen
    ) {
      return;
    }

    const seen = readCompletedTourPages(
      typeof window !== 'undefined' ? window.localStorage : null,
      communityUser.uid,
    );
    if (seen.has(currentTourPageId)) return;

    const timer = window.setTimeout(() => {
      setActiveTourPage((prev) => prev || currentTourPageId);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    standaloneParams,
    activeInfoPage,
    authReady,
    communityUser,
    showPreLanding,
    currentTourPageId,
    securityModalOpen,
    vaultModalMode,
    oneTimeRecoveryKey,
    suggestionTarget,
    adminSuggestionsOpen,
  ]);

  // Real browser connectivity awareness (shows a subtle offline banner only when disconnected)
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Support browser back/forward navigation for ?page=privacy|terms|contact links
  useEffect(() => {
    const handlePopState = () => {
      setActiveInfoPage(parsePublicInfoPageParam(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleOpenInfoPage = useCallback((page: PublicInfoPageId) => {
    setActiveInfoPage(page);
    try {
      const nextUrl = buildPublicInfoPageUrl(page, {
        pathname: window.location.pathname,
        search: window.location.search,
      });
      window.history.pushState(null, '', nextUrl);
    } catch {
      // Ignore history API errors in restricted frames
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleCloseInfoPage = useCallback(() => {
    setActiveInfoPage(null);
    try {
      const nextUrl = buildPublicInfoPageUrl(null, {
        pathname: window.location.pathname,
        search: window.location.search,
      });
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // Ignore history API errors in restricted frames
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Dismiss any open tour cleanly if the user leaves or closes that specific screen
  useEffect(() => {
    setActiveTourPage((prev) => {
      if (prev && prev !== currentTourPageId) {
        setActiveTourStepId(null);
        return null;
      }
      return prev;
    });
  }, [currentTourPageId]);

  const handleDismissPreLanding = useCallback((targetSection: AppSection = 'library') => {
    try {
      window.sessionStorage.setItem(PRELANDING_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    setActiveSection(targetSection);
    setShowPreLanding(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Mandatory Email & Password Sign-In (unwraps or initializes Master Vault Key automatically)
  const handleEmailSignIn = useCallback(
    async (params: { email: string; password: string; rememberMe: boolean }) => {
      setLandingAuthError(null);
      setIsSigningInApp(true);
      try {
        const user = await signInWithEmailPassword(params);
        setCommunityUser(user);

        if (!user.emailVerified) {
          // Hold password strictly in memory for this tab so verifying email initializes vault seamlessly
          pendingSignupPasswordRef.current = {
            password: params.password,
            rememberMe: params.rememberMe,
          };
          return;
        }

        const unlockResult = await unlockOrInitializeVaultWithPassword({
          user,
          loginPassword: params.password,
          rememberOnDevice: params.rememberMe,
        });

        if (unlockResult.status === 'unlocked') {
          setActiveVaultKey(unlockResult.key);
          setVaultKeySource(params.rememberMe ? 'indexeddb' : 'memory');
          if (unlockResult.createdNewKeyring && unlockResult.oneTimeRecoveryKey) {
            setOneTimeRecoveryKey(unlockResult.oneTimeRecoveryKey);
          }
          setVaultModalMode(null);
          pendingResetNewPasswordRef.current = null;
        } else {
          // User reset a forgotten password via email link -> prompt once to recover or reset vault key
          pendingResetNewPasswordRef.current = params.password;
          setActiveVaultKey(null);
          setVaultKeySource(null);
          setVaultModalMode('password_reset_recovery');
        }

        handleDismissPreLanding('library');
      } catch (err) {
        setLandingAuthError(
          err instanceof Error ? err.message : 'Sign-in failed. Please check your email and password.',
        );
      } finally {
        setIsSigningInApp(false);
      }
    },
    [handleDismissPreLanding],
  );

  // Mandatory Email & Password Sign-Up (enforces strong policy + sends email verification link)
  const handleEmailSignUp = useCallback(
    async (params: {
      displayName: string;
      email: string;
      password: string;
      rememberMe: boolean;
    }) => {
      setLandingAuthError(null);
      setIsSigningInApp(true);
      try {
        const user = await signUpWithEmailPassword(params);
        // Keep password strictly in memory for this tab so once email verification completes we auto-create keyring
        pendingSignupPasswordRef.current = {
          password: params.password,
          rememberMe: params.rememberMe,
        };
        setCommunityUser(user);
      } catch (err) {
        setLandingAuthError(
          err instanceof Error ? err.message : 'Could not create account. Please try again.',
        );
      } finally {
        setIsSigningInApp(false);
      }
    },
    [],
  );

  const handleForgotPassword = useCallback(async (email: string) => {
    setLandingAuthError(null);
    setIsSigningInApp(true);
    try {
      await sendPasswordReset(email);
    } finally {
      setIsSigningInApp(false);
    }
  }, []);

  const handleCheckEmailVerified = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    const isNowVerified = await refreshEmailVerification(current);
    if (!isNowVerified || !auth.currentUser) return false;

    const refreshedUser = auth.currentUser;
    setCommunityUser(refreshedUser);

    const pending = pendingSignupPasswordRef.current;
    pendingSignupPasswordRef.current = null;
    if (pending) {
      try {
        const res = await unlockOrInitializeVaultWithPassword({
          user: refreshedUser,
          loginPassword: pending.password,
          rememberOnDevice: pending.rememberMe,
        });
        if (res.status === 'unlocked') {
          setActiveVaultKey(res.key);
          setVaultKeySource(pending.rememberMe ? 'indexeddb' : 'memory');
          if (res.createdNewKeyring && res.oneTimeRecoveryKey) {
            setOneTimeRecoveryKey(res.oneTimeRecoveryKey);
          }
        }
      } catch {
        // User can still unlock via password prompt if needed
      }
    }

    handleDismissPreLanding('library');
    return true;
  }, [handleDismissPreLanding]);

  const handleRequestUnlockVault = useCallback((onUnlocked?: (key: CryptoKey) => void) => {
    postUnlockCallbackRef.current = onUnlocked || null;
    setVaultModalMode('session_unlock');
  }, []);

  const handleUnlockVaultWithCurrentPassword = useCallback(
    async (password: string, rememberOnDevice: boolean) => {
      if (!communityUser) return;
      const result = await unlockOrInitializeVaultWithPassword({
        user: communityUser,
        loginPassword: password,
        rememberOnDevice,
      });

      if (result.status === 'unlocked') {
        setActiveVaultKey(result.key);
        setVaultKeySource(rememberOnDevice ? 'indexeddb' : 'memory');
        if (result.createdNewKeyring && result.oneTimeRecoveryKey) {
          setOneTimeRecoveryKey(result.oneTimeRecoveryKey);
        }
        setVaultModalMode(null);
        const cb = postUnlockCallbackRef.current;
        postUnlockCallbackRef.current = null;
        if (cb) cb(result.key);
      } else {
        pendingResetNewPasswordRef.current = password;
        setVaultModalMode('password_reset_recovery');
      }
    },
    [communityUser],
  );

  const handleRecoverVaultAfterReset = useCallback(
    async (params: {
      recoveryMode: 'recovery_key' | 'previous_password';
      recoverySecret: string;
      newLoginPassword?: string;
      rememberOnDevice: boolean;
    }) => {
      if (!communityUser) return;
      const newPassword = params.newLoginPassword || pendingResetNewPasswordRef.current;
      if (!newPassword) {
        throw new Error('Please enter your new current account password.');
      }

      const res = await recoverAndRewrapVaultKey({
        user: communityUser,
        recoveryMode: params.recoveryMode,
        recoverySecret: params.recoverySecret,
        newLoginPassword: newPassword,
        rememberOnDevice: params.rememberOnDevice,
      });

      pendingResetNewPasswordRef.current = null;
      setActiveVaultKey(res.key);
      setVaultKeySource(params.rememberOnDevice ? 'indexeddb' : 'memory');
      setVaultModalMode(null);

      const cb = postUnlockCallbackRef.current;
      postUnlockCallbackRef.current = null;
      if (cb) cb(res.key);
    },
    [communityUser],
  );

  const handleResetFreshVaultKey = useCallback(
    async (newLoginPassword: string | undefined, rememberOnDevice: boolean) => {
      if (!communityUser) return;
      const passwordToUse = newLoginPassword || pendingResetNewPasswordRef.current;
      if (!passwordToUse) {
        throw new Error('Please enter your current account password.');
      }

      const res = await resetVaultWithFreshMasterKey({
        user: communityUser,
        newLoginPassword: passwordToUse,
        rememberOnDevice,
      });

      pendingResetNewPasswordRef.current = null;
      setActiveVaultKey(res.key);
      setVaultKeySource(rememberOnDevice ? 'indexeddb' : 'memory');
      setVaultModalMode(null);
      setOneTimeRecoveryKey(res.oneTimeRecoveryKey);

      const cb = postUnlockCallbackRef.current;
      postUnlockCallbackRef.current = null;
      if (cb) cb(res.key);
    },
    [communityUser],
  );

  const handleChangePassword = useCallback(
    async (params: {
      currentPassword: string;
      newPassword: string;
      rememberOnDevice: boolean;
    }) => {
      if (!communityUser) return;
      // 1. Re-authenticate with current password & update Firebase Auth password
      await changeFirebaseAccountPassword({
        user: communityUser,
        currentPassword: params.currentPassword,
        newPassword: params.newPassword,
      });
      // 2. Seamlessly re-wrap the existing Master Vault Key with the new password
      const rewrapped = await rewrapVaultKeyForPasswordChange({
        user: communityUser,
        currentPassword: params.currentPassword,
        newPassword: params.newPassword,
        rememberOnDevice: params.rememberOnDevice,
      });
      setActiveVaultKey(rewrapped.key);
      setVaultKeySource(params.rememberOnDevice ? 'indexeddb' : 'memory');
    },
    [communityUser],
  );

  const handleForgetDeviceKey = useCallback(async () => {
    if (!communityUser) return;
    await forgetDeviceVaultKeyOnly(communityUser.uid);
    if (activeVaultKey) {
      setVaultKeySource('memory');
    }
  }, [communityUser, activeVaultKey]);

  const handleSignOutApp = useCallback(async () => {
    setOpenWindows([]);
    setAudioQueueState((prev) => clearAudioQueue(prev));
    setSuggestionTarget(null);
    setAdminSuggestionsOpen(false);
    setSecurityModalOpen(false);
    setVaultModalMode(null);
    setOneTimeRecoveryKey(null);
    setActiveVaultKey(null);
    setVaultKeySource(null);
    pendingSignupPasswordRef.current = null;
    pendingResetNewPasswordRef.current = null;
    postUnlockCallbackRef.current = null;
    try {
      window.sessionStorage.removeItem(PRELANDING_DISMISSED_KEY);
    } catch {
      // Ignore storage errors
    }
    await signOutCommunity();
    setShowPreLanding(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleDeleteAccount = useCallback(
    async (currentPassword: string) => {
      if (!communityUser) return;
      await deleteAccountAndAllUserData({
        user: communityUser,
        currentPassword,
      });
      setOpenWindows([]);
      setAudioQueueState((prev) => clearAudioQueue(prev));
      setSuggestionTarget(null);
      setAdminSuggestionsOpen(false);
      setSecurityModalOpen(false);
      setVaultModalMode(null);
      setOneTimeRecoveryKey(null);
      setActiveVaultKey(null);
      setVaultKeySource(null);
      setActiveInfoPage(null);
      pendingSignupPasswordRef.current = null;
      pendingResetNewPasswordRef.current = null;
      postUnlockCallbackRef.current = null;
      setShowPreLanding(true);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [communityUser],
  );

  const syncFromDrive = useCallback(async (accessToken?: string | null) => {
    setIsSyncingDrive(true);
    setDriveError(null);
    try {
      const liveArchives = await fetchDriveArchives({ accessToken });
      if (!liveArchives) return;
      setArchives(liveArchives);

      // Automatically load any *.json MCQ quiz files found across the 5 subject Drive folders
      const allQuizArtifacts = liveArchives.flatMap((a) => a.quizFiles);
      if (allQuizArtifacts.length > 0) {
        const liveQuizzes = await fetchDriveQuizzes(allQuizArtifacts, { accessToken });
        if (liveQuizzes.length > 0) {
          const liveSubjects = new Set(liveQuizzes.map((q) => q.subjectId));
          setQuizzes((prev) => {
            const fallbackSamples = prev.filter(
              (q) => q.sourceLabel.startsWith('Sample') && !liveSubjects.has(q.subjectId),
            );
            return [...liveQuizzes, ...fallbackSamples];
          });
        }
      }

      // Automatically load any *.json Descriptive Test files from Subject > Descriptive folders
      const allDescriptiveArtifacts = liveArchives.flatMap((a) => a.descriptiveFiles);
      if (allDescriptiveArtifacts.length > 0) {
        const liveDescriptive = await fetchDriveDescriptiveTests(allDescriptiveArtifacts, {
          accessToken,
        });
        if (liveDescriptive.length > 0) {
          const liveDescSubjects = new Set(liveDescriptive.map((t) => t.subjectId));
          setDescriptiveTests((prev) => {
            const fallbackSamples = prev.filter(
              (t) => t.sourceLabel.startsWith('Sample') && !liveDescSubjects.has(t.subjectId),
            );
            return [...liveDescriptive, ...fallbackSamples];
          });
        }
      }
    } catch (err) {
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Could not sync Google Drive folders. Showing preview catalog.',
      );
    } finally {
      setIsSyncingDrive(false);
    }
  }, []);

  // Initialize Drive OAuth listener + auto-sync public Drive folders once user is authenticated
  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setConnectedUserEmail(user.email || user.displayName || 'Connected Google Account');
        void syncFromDrive(token);
      },
      () => {
        setConnectedUserEmail(null);
      },
    );

    return () => unsubscribe();
  }, [syncFromDrive]);

  // Track mandatory Firebase Auth user state & auto-restore remembered non-extractable vault key
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCommunityUser(user);
      setAuthReady(true);

      if (!user) {
        setActiveVaultKey(null);
        setVaultKeySource(null);
        return;
      }

      if (user.emailVerified) {
        void tryRestoreSessionVaultKey(user).then((restored) => {
          if (restored.status === 'unlocked' && restored.key) {
            setActiveVaultKey(restored.key);
            setVaultKeySource(restored.source || 'indexeddb');
          }
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // Sync public Drive folders & bundled sample quiz once signed in & verified
  useEffect(() => {
    if (!communityUser || !communityUser.emailVerified) return;
    if (hasPublicDriveConfiguration()) {
      void syncFromDrive(null);
    }
  }, [communityUser, syncFromDrive]);

  useEffect(() => {
    if (!communityUser || !communityUser.emailVerified) return;
    let cancelled = false;
    loadBundledSampleQuiz().then((sample) => {
      if (cancelled || !sample) return;
      setQuizzes((prev) => {
        const hasLiveForSubject = prev.some(
          (q) => q.subjectId === sample.subjectId && !q.sourceLabel.startsWith('Sample'),
        );
        if (hasLiveForSubject || prev.some((q) => q.quizId === sample.quizId)) return prev;
        return [sample, ...prev];
      });
    });
    loadBundledSampleDescriptiveTest().then((sampleDesc) => {
      if (cancelled || !sampleDesc) return;
      setDescriptiveTests((prev) => {
        const hasLiveForSubject = prev.some(
          (t) => t.subjectId === sampleDesc.subjectId && !t.sourceLabel.startsWith('Sample'),
        );
        if (hasLiveForSubject || prev.some((t) => t.testId === sampleDesc.testId)) return prev;
        return [sampleDesc, ...prev];
      });
    });
    return () => {
      cancelled = true;
    };
  }, [communityUser]);

  // Global "/" shortcut to focus the header search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (standaloneParams || !communityUser || !communityUser.emailVerified || showPreLanding) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const hasMaximizedWindow = openWindows.some((w) => w.isMaximized && !w.isMinimized);
      if (e.key === '/' && !hasMaximizedWindow) {
        e.preventDefault();
        setActiveSection('library');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openWindows, showPreLanding, standaloneParams, communityUser]);

  const handleNavigateSection = (section: AppSection) => {
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSignInGoogle = async () => {
    setDriveError(null);
    setIsSyncingDrive(true);
    try {
      const result = await googleSignIn();
      if (result) {
        setConnectedUserEmail(
          result.user.email || result.user.displayName || 'Connected Google Account',
        );
        await syncFromDrive(result.accessToken);
      }
    } catch (err) {
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Google Drive sign-in was cancelled or blocked by browser popup settings.',
      );
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleSignOutGoogle = async () => {
    await logoutGoogle();
    setConnectedUserEmail(null);
    setDriveError(null);
    if (hasPublicDriveConfiguration()) {
      await syncFromDrive(null);
    } else {
      setArchives(buildDemoArchives());
      setQuizzes(SEED_QUIZZES);
    }
  };

  const handleRefreshDrive = async () => {
    const token = await getAccessToken();
    await syncFromDrive(token);
  };

  // Background audio queue handlers (never opens a separate viewer window!)
  const handlePlayAudioInBackground = useCallback(
    (artifact: RevisionArtifact, chapter: ChapterGroup) => {
      setAudioQueueState((prev) =>
        playAudioNow(prev, { artifact, chapterTitle: chapter.title }),
      );
    },
    [],
  );

  const handleQueueAudio = useCallback((artifact: RevisionArtifact, chapter: ChapterGroup) => {
    setAudioQueueState(
      (prev) => enqueueAudioTrack(prev, { artifact, chapterTitle: chapter.title }).state,
    );
  }, []);

  // Multi-window handlers (audio routes to background player; ICAI modules never open in viewer)
  const handleOpenArtifact = useCallback(
    (artifact: RevisionArtifact, chapter: ChapterGroup) => {
      if (artifact.externalRedirectUrl) {
        return;
      }
      if (artifact.category === 'audio') {
        handlePlayAudioInBackground(artifact, chapter);
        return;
      }
      setOpenWindows((prev) => openOrFocusWindow(prev, artifact, chapter, getViewportSize()));
    },
    [handlePlayAudioInBackground],
  );

  const handleFocusWindow = useCallback((windowId: string) => {
    setOpenWindows((prev) => bringWindowToFront(prev, windowId));
  }, []);

  const handleMoveResizeWindow = useCallback((windowId: string, rect: WindowRect) => {
    setOpenWindows((prev) =>
      prev.map((w) => (w.windowId === windowId ? { ...w, ...rect } : w)),
    );
  }, []);

  const handleToggleMaximizeWindow = useCallback((windowId: string) => {
    setOpenWindows((prev) => {
      const maxZ = prev.reduce((acc, item) => Math.max(acc, item.zIndex), 50);
      return prev.map((w) =>
        w.windowId === windowId
          ? { ...w, isMaximized: !w.isMaximized, isMinimized: false, zIndex: maxZ + 1 }
          : w,
      );
    });
  }, []);

  const handleMinimizeWindow = useCallback((windowId: string) => {
    setOpenWindows((prev) =>
      prev.map((w) =>
        w.windowId === windowId ? { ...w, isMinimized: true, isMaximized: false } : w,
      ),
    );
  }, []);

  const handleCloseWindow = useCallback((windowId: string) => {
    setOpenWindows((prev) => prev.filter((w) => w.windowId !== windowId));
  }, []);

  const handleSelectArtifactInWindow = useCallback(
    (windowId: string, nextArtifact: RevisionArtifact) => {
      setOpenWindows((prev) =>
        prev.map((w) => (w.windowId === windowId ? { ...w, artifact: nextArtifact } : w)),
      );
    },
    [],
  );

  const handleSelectChapterInWindow = useCallback(
    (windowId: string, nextChapter: ChapterGroup) => {
      const firstVisual =
        nextChapter.allArtifacts.find(
          (a) => a.category !== 'audio' && !a.externalRedirectUrl,
        ) ||
        nextChapter.allArtifacts.find((a) => a.category !== 'audio') ||
        nextChapter.allArtifacts[0];
      if (!firstVisual) return;
      setOpenWindows((prev) =>
        prev.map((w) =>
          w.windowId === windowId
            ? { ...w, chapter: nextChapter, artifact: firstVisual }
            : w,
        ),
      );
    },
    [],
  );

  const handleTileWindows = useCallback(() => {
    setOpenWindows((prev) => tileOpenWindows(prev, getViewportSize()));
  }, []);

  const handleCloseAllWindows = useCallback(() => {
    setOpenWindows([]);
  }, []);

  const focusedWindowId = useMemo(() => {
    const visible = openWindows.filter((w) => !w.isMinimized);
    if (visible.length === 0) return null;
    return visible.reduce((top, curr) => (curr.zIndex > top.zIndex ? curr : top), visible[0])
      .windowId;
  }, [openWindows]);

  const openArtifactIds = useMemo(
    () => new Set(openWindows.map((w) => w.artifact.id)),
    [openWindows],
  );

  const activeAudioId = useMemo(() => {
    const item =
      audioQueueState.currentIndex >= 0
        ? audioQueueState.items[audioQueueState.currentIndex]
        : null;
    return item ? item.artifact.id : null;
  }, [audioQueueState]);

  const queuedAudioIds = useMemo(
    () => new Set(audioQueueState.items.map((item) => item.artifact.id)),
    [audioQueueState.items],
  );

  const hasAudioBar = audioQueueState.items.length > 0;

  const activeSubject = SUBJECT_MAP[selectedSubjectId] || SUBJECT_MAP.fr;

  const activeTotalFiles = useMemo(
    () => archives.reduce((sum, a) => sum + a.totalArtifacts, 0),
    [archives],
  );

  // Resolve standalone new-tab reader target if ?view=<fileId>&subject=<id> is in URL
  const standaloneResolved = useMemo(() => {
    if (!standaloneParams) return null;
    const targetId = standaloneOverrideId || standaloneParams.fileId;

    for (const archive of archives) {
      for (const ch of archive.chapters) {
        const found = ch.allArtifacts.find((a) => a.id === targetId);
        if (found) {
          return { artifact: found, chapter: ch };
        }
      }
    }

    const fallbackCategory = standaloneParams.category || 'module';
    const fallbackTitle = standaloneParams.title || 'CA Final Revision Artifact';
    const isDriveSource = standaloneParams.source !== 'demo';
    const fallbackArtifact: RevisionArtifact = {
      id: targetId,
      subjectId: standaloneParams.subjectId,
      title: fallbackTitle,
      rawFileName: fallbackTitle,
      category: fallbackCategory,
      mimeType:
        fallbackCategory === 'audio'
          ? 'audio/mpeg'
          : fallbackCategory === 'video'
            ? 'video/mp4'
            : 'application/pdf',
      chapterKey: standaloneParams.chapterKey || 'standalone',
      chapterNumber: null,
      chapterTitle: SUBJECT_MAP[standaloneParams.subjectId]?.name || 'Revision Hub',
      standards: [],
      folderBreadcrumb: [SUBJECT_MAP[standaloneParams.subjectId]?.name || 'Drive'],
      sizeBytes: null,
      drivePreviewUrl: isDriveSource ? buildDrivePreviewUrl(targetId) : null,
      externalRedirectUrl: null,
      source: standaloneParams.source || 'drive_public',
    };

    const fallbackChapter: ChapterGroup = {
      chapterKey: fallbackArtifact.chapterKey,
      chapterNumber: null,
      title: fallbackArtifact.chapterTitle,
      subjectId: standaloneParams.subjectId,
      sectionKind: 'chapter',
      partLabel: null,
      standards: [],
      modules: fallbackCategory === 'module' ? [fallbackArtifact] : [],
      slides: fallbackCategory === 'slides' ? [fallbackArtifact] : [],
      infographics: fallbackCategory === 'infographic' ? [fallbackArtifact] : [],
      audioOverviews: fallbackCategory === 'audio' ? [fallbackArtifact] : [],
      videoOverviews: fallbackCategory === 'video' ? [fallbackArtifact] : [],
      practiceQa: fallbackCategory === 'practice_qa' ? [fallbackArtifact] : [],
      revisionVisuals:
        fallbackCategory === 'slides' || fallbackCategory === 'infographic'
          ? [fallbackArtifact]
          : [],
      otherFiles: [],
      allArtifacts: [fallbackArtifact],
    };

    return { artifact: fallbackArtifact, chapter: fallbackChapter };
  }, [standaloneParams, standaloneOverrideId, archives]);

  // Publicly accessible Privacy Policy, Terms & Disclaimer, and Contact Us & FAQ pages
  if (activeInfoPage) {
    return (
      <PublicInfoPages
        activePage={activeInfoPage}
        isSignedIn={Boolean(communityUser && communityUser.emailVerified)}
        onSelectPage={handleOpenInfoPage}
        onBack={handleCloseInfoPage}
        onOpenSecurity={
          communityUser && communityUser.emailVerified
            ? () => {
                handleCloseInfoPage();
                setShowPreLanding(false);
                setSecurityModalOpen(true);
              }
            : undefined
        }
        onOpenFeedback={
          communityUser && communityUser.emailVerified
            ? () => {
                handleCloseInfoPage();
                setShowPreLanding(false);
                setActiveSection('feedback');
              }
            : undefined
        }
      />
    );
  }

  // Wait for Firebase Auth hydration before rendering gated standalone or previously dismissed views
  if (!authReady && (standaloneParams || !showPreLanding)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" aria-hidden="true" />
          <p className="text-sm font-medium">Checking your sign-in session...</p>
        </div>
      </div>
    );
  }

  // Mandatory Password Sign-In Gate: unauthenticated visitors must sign in with Email & Password
  if (!communityUser) {
    return (
      <PreLandingView
        isSignedIn={false}
        isAuthLoading={isSigningInApp}
        authError={landingAuthError}
        defaultRememberMe={getRememberMePreference()}
        onEnterHub={handleDismissPreLanding}
        onSignIn={handleEmailSignIn}
        onSignUp={handleEmailSignUp}
        onForgotPassword={handleForgotPassword}
        onOpenInfoPage={handleOpenInfoPage}
        onClearAuthError={() => setLandingAuthError(null)}
      />
    );
  }

  // Mandatory Email Verification Gate (required by Firestore security rules and AI evaluator)
  if (!communityUser.emailVerified) {
    return (
      <EmailVerificationGate
        email={communityUser.email || 'your email'}
        displayName={communityUser.displayName}
        onCheckVerified={handleCheckEmailVerified}
        onResendEmail={() => resendVerificationEmail(communityUser)}
        onSignOut={handleSignOutApp}
      />
    );
  }

  // Dedicated Full-Tab View-Only Mode (opened via "New tab" button by signed-in users)
  if (standaloneParams && standaloneResolved) {
    const standaloneWindow: ViewerWindowInstance = {
      windowId: `standalone-${standaloneResolved.artifact.id}`,
      artifact: standaloneResolved.artifact,
      chapter: standaloneResolved.chapter,
      x: 0,
      y: 0,
      width: 1280,
      height: 800,
      zIndex: 50,
      isMaximized: true,
      isMinimized: false,
    };

    const hubReturnUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : './';

    const standaloneSubjectChapters =
      archives.find((a) => a.meta.id === standaloneResolved.artifact.subjectId)?.chapters || [
        standaloneResolved.chapter,
      ];

    const syncStandaloneUrl = (nextArtifact: RevisionArtifact, nextChapter: ChapterGroup) => {
      setStandaloneOverrideId(nextArtifact.id);
      try {
        const nextUrl = buildStandaloneViewerUrl(nextArtifact, nextChapter);
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // Ignore history errors
      }
    };

    return (
      <>
        <ProtectedViewerWindow
          windowInstance={standaloneWindow}
          subjectChapters={standaloneSubjectChapters}
          isFocused={true}
          standaloneMode={true}
          onFocus={() => {}}
          onMoveResize={() => {}}
          onToggleMaximize={() => {}}
          onClose={() => {}}
          onSelectArtifactInWindow={(next) => syncStandaloneUrl(next, standaloneResolved.chapter)}
          onSelectChapterInWindow={(nextChapter) => {
            const first =
              nextChapter.allArtifacts.find(
                (a) => a.category !== 'audio' && !a.externalRedirectUrl,
              ) ||
              nextChapter.allArtifacts.find((a) => a.category !== 'audio') ||
              nextChapter.allArtifacts[0];
            if (first) syncStandaloneUrl(first, nextChapter);
          }}
          onPlayAudioInBackground={handlePlayAudioInBackground}
          onQueueAudio={handleQueueAudio}
          hubReturnUrl={hubReturnUrl}
        />

        <BackgroundAudioBar
          queueState={audioQueueState}
          onSetSpeed={(speed) => setAudioQueueState((prev) => ({ ...prev, speed }))}
          onNext={() => setAudioQueueState((prev) => advanceAudioQueue(prev, 'next').state)}
          onPrev={() => setAudioQueueState((prev) => advanceAudioQueue(prev, 'prev').state)}
          onSelectIndex={(index) =>
            setAudioQueueState((prev) => selectAudioQueueIndex(prev, index))
          }
          onRemoveItem={(id) => setAudioQueueState((prev) => removeFromAudioQueue(prev, id))}
          onReorderItem={(from, to) =>
            setAudioQueueState((prev) => reorderAudioQueue(prev, from, to))
          }
          onClearAll={() => setAudioQueueState((prev) => clearAudioQueue(prev))}
        />
      </>
    );
  }

  // Signed-in user visiting landing page (first load of session or via "About & Disclaimer")
  if (showPreLanding) {
    return (
      <PreLandingView
        isSignedIn={true}
        userDisplayName={communityUser.displayName}
        userEmail={communityUser.email}
        isAuthLoading={isSigningInApp}
        authError={landingAuthError}
        defaultRememberMe={getRememberMePreference()}
        onEnterHub={handleDismissPreLanding}
        onSignIn={handleEmailSignIn}
        onSignUp={handleEmailSignUp}
        onForgotPassword={handleForgotPassword}
        onOpenInfoPage={handleOpenInfoPage}
        onClearAuthError={() => setLandingAuthError(null)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {isOffline && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-medium text-amber-900 flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            You appear to be offline. Drafts remain saved locally in your browser; reconnect to
            sync with your encrypted vault or run AI analysis.
          </span>
        </div>
      )}

      <TopBar
        activeSection={activeSection}
        activeSubjectName={activeSubject.name}
        onNavigate={handleNavigateSection}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchInputRef={searchInputRef}
        userDisplayName={communityUser.displayName || communityUser.email}
        vaultUnlocked={Boolean(activeVaultKey)}
        onStartTour={handleStartCurrentPageTour}
        onOpenSecurity={() => setSecurityModalOpen(true)}
        onSignOut={() => void handleSignOutApp()}
      />

      <main className="flex-1">
        <ErrorBoundary>
          {activeSection === 'library' && (
            <LibraryView
              archives={archives}
              selectedSubjectId={selectedSubjectId}
              onSelectSubject={setSelectedSubjectId}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              onOpenArtifact={handleOpenArtifact}
              onQueueAudio={handleQueueAudio}
              openArtifactIds={openArtifactIds}
              activeAudioId={activeAudioId}
              queuedAudioIds={queuedAudioIds}
              onSuggestChapter={(chapter, subjectName) =>
                setSuggestionTarget({ chapter, subjectName })
              }
              isAdmin={isAdmin}
              onOpenAdminSuggestions={() => setAdminSuggestionsOpen(true)}
              isSyncingDrive={isSyncingDrive}
              driveError={driveError}
              connectedUserEmail={connectedUserEmail}
              onSignInGoogle={handleSignInGoogle}
              onSignOutGoogle={handleSignOutGoogle}
              onRefreshDrive={handleRefreshDrive}
            />
          )}

          {activeSection === 'doubts' && (
            <DoubtCommunityView
              archives={archives}
              defaultSubjectId={selectedSubjectId}
              communityUser={communityUser}
              authReady={authReady}
              onSignInCommunity={async () => {
                setShowPreLanding(true);
              }}
              onSignOutCommunity={handleSignOutApp}
            />
          )}

          {activeSection === 'quiz' && (
            <PopQuizView
              quizzes={quizzes}
              defaultSubjectId={selectedSubjectId}
              communityUser={communityUser}
              authReady={authReady}
              onSignInCommunity={async () => {
                setShowPreLanding(true);
              }}
              onSignOutCommunity={handleSignOutApp}
              onQuizRunnerActiveChange={setQuizRunnerActive}
            />
          )}

          {activeSection === 'descriptive' && (
            <DescriptiveLabView
              descriptiveTests={descriptiveTests}
              defaultSubjectId={selectedSubjectId}
              communityUser={communityUser}
              authReady={authReady}
              activeVaultKey={activeVaultKey}
              onRequestUnlockVault={handleRequestUnlockVault}
              onStudioActiveChange={setDescriptiveInStudio}
              onCalculatorOpenChange={setDescriptiveCalcOpen}
              onBatchModalOpenChange={setDescriptiveBatchOpen}
              activeTourStepId={activeTourStepId}
              onStartStudioTour={() => setActiveTourPage('descriptive_studio')}
              onStartCalculatorTour={() => setActiveTourPage('descriptive_calculator')}
              onStartBatchTour={() => setActiveTourPage('descriptive_batch')}
            />
          )}

          {activeSection === 'feedback' && <FeedbackView />}
        </ErrorBoundary>
      </main>

      <footer
        className={`border-t border-slate-200 bg-white mt-12 ${hasAudioBar ? 'pb-24' : ''}`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">CA Final Revision Hub</p>
            <p>
              GitHub Pages (<span className="font-mono">{DRIVE_CONFIG.githubRepoName}</span>) ·{' '}
              <span className="font-mono tabular-nums">{activeTotalFiles}</span> view-only materials
              indexed
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => handleNavigateSection('library')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Library
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('doubts')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Doubts
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('quiz')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Pop Quiz
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('descriptive')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Descriptive Lab
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('feedback')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Feedback
            </button>
            <button
              type="button"
              onClick={() => setSecurityModalOpen(true)}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Account Security
            </button>
            <button
              type="button"
              onClick={() => handleOpenInfoPage('privacy')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => handleOpenInfoPage('terms')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Terms &amp; Disclaimer
            </button>
            <button
              type="button"
              onClick={() => handleOpenInfoPage('contact')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Contact Us &amp; FAQ
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPreLanding(true);
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Overview
            </button>
          </div>
        </div>
      </footer>

      {/* Floating Draggable & Resizable Multi-Window Document Viewers */}
      {openWindows
        .filter((win) => !win.isMinimized)
        .map((win) => {
          const windowSubjectChapters =
            archives.find((a) => a.meta.id === win.artifact.subjectId)?.chapters || [win.chapter];
          return (
            <ProtectedViewerWindow
              key={win.windowId}
              windowInstance={win}
              subjectChapters={windowSubjectChapters}
              isFocused={win.windowId === focusedWindowId}
              onFocus={() => handleFocusWindow(win.windowId)}
              onMoveResize={(rect) => handleMoveResizeWindow(win.windowId, rect)}
              onToggleMaximize={() => handleToggleMaximizeWindow(win.windowId)}
              onMinimize={() => handleMinimizeWindow(win.windowId)}
              onClose={() => handleCloseWindow(win.windowId)}
              onSelectArtifactInWindow={(next) => handleSelectArtifactInWindow(win.windowId, next)}
              onSelectChapterInWindow={(nextChapter) =>
                handleSelectChapterInWindow(win.windowId, nextChapter)
              }
              onOpenArtifactInNewWindow={(next) => handleOpenArtifact(next, win.chapter)}
              onPlayAudioInBackground={handlePlayAudioInBackground}
              onQueueAudio={handleQueueAudio}
            />
          );
        })}

      {/* Bottom Taskbar Dock for Switching, Restoring, and Tiling Open Windows */}
      <WindowDock
        windows={openWindows}
        focusedWindowId={focusedWindowId}
        hasAudioBar={hasAudioBar}
        onFocusOrRestore={handleFocusWindow}
        onCloseWindow={handleCloseWindow}
        onTileWindows={handleTileWindows}
        onCloseAll={handleCloseAllWindows}
      />

      {/* Persistent Background Audio Revision Player & Queue */}
      <BackgroundAudioBar
        queueState={audioQueueState}
        onSetSpeed={(speed) => setAudioQueueState((prev) => ({ ...prev, speed }))}
        onNext={() => setAudioQueueState((prev) => advanceAudioQueue(prev, 'next').state)}
        onPrev={() => setAudioQueueState((prev) => advanceAudioQueue(prev, 'prev').state)}
        onSelectIndex={(index) =>
          setAudioQueueState((prev) => selectAudioQueueIndex(prev, index))
        }
        onRemoveItem={(id) => setAudioQueueState((prev) => removeFromAudioQueue(prev, id))}
        onReorderItem={(from, to) =>
          setAudioQueueState((prev) => reorderAudioQueue(prev, from, to))
        }
        onClearAll={() => setAudioQueueState((prev) => clearAudioQueue(prev))}
      />

      {/* Write-Only Private Chapter Suggestion Modal */}
      {suggestionTarget && (
        <ChapterSuggestionModal
          chapter={suggestionTarget.chapter}
          subjectName={suggestionTarget.subjectName}
          user={communityUser}
          onClose={() => setSuggestionTarget(null)}
        />
      )}

      {/* Admin-Only On-Demand Chapter Suggestions Inbox */}
      {adminSuggestionsOpen && isAdmin && (
        <AdminSuggestionsDrawer onClose={() => setAdminSuggestionsOpen(false)} />
      )}

      {/* One-Time Recovery Key Backup Modal (shown once after first Master Vault Key creation) */}
      {oneTimeRecoveryKey && (
        <RecoveryKeyBackupModal
          recoveryKey={oneTimeRecoveryKey}
          userEmail={communityUser.email || ''}
          onConfirmSaved={() => setOneTimeRecoveryKey(null)}
        />
      )}

      {/* Vault Session Unlock or Post-Reset Recovery Modal */}
      {vaultModalMode && !oneTimeRecoveryKey && (
        <VaultUnlockOrRecoveryModal
          mode={vaultModalMode}
          userEmail={communityUser.email || ''}
          hasPendingNewPassword={Boolean(pendingResetNewPasswordRef.current)}
          onUnlockWithCurrentPassword={handleUnlockVaultWithCurrentPassword}
          onRecoverVault={handleRecoverVaultAfterReset}
          onResetFreshVaultKey={handleResetFreshVaultKey}
          onClose={
            vaultModalMode === 'session_unlock'
              ? () => {
                  postUnlockCallbackRef.current = null;
                  setVaultModalMode(null);
                }
              : undefined
          }
        />
      )}

      {/* Account & Encryption Security Modal (Change Password, Device Control & Account Erasure) */}
      <AccountSecurityModal
        isOpen={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        userEmail={communityUser.email || ''}
        userDisplayName={communityUser.displayName}
        vaultUnlocked={Boolean(activeVaultKey)}
        vaultKeySource={vaultKeySource}
        onOpenVaultUnlock={() => setVaultModalMode('session_unlock')}
        onForgetDeviceKey={handleForgetDeviceKey}
        onChangePassword={handleChangePassword}
        onDeleteAccount={handleDeleteAccount}
        onOpenPrivacyPolicy={() => handleOpenInfoPage('privacy')}
      />

      {/* Interactive First-Visit Spotlight Walkthrough Overlay */}
      <GuidedTourOverlay
        pageId={activeTourPage}
        onComplete={handleCompleteOrSkipTour}
        onSkip={handleCompleteOrSkipTour}
        onStepChange={handleTourStepChange}
      />
    </div>
  );
}
