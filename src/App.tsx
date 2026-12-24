import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { AdminSuggestionsDrawer } from './components/AdminSuggestionsDrawer';
import { BackgroundAudioBar } from './components/BackgroundAudioBar';
import { ChapterSuggestionModal } from './components/ChapterSuggestionModal';
import { DescriptiveLabView } from './components/DescriptiveLabView';
import { DoubtCommunityView } from './components/DoubtCommunityView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedbackView } from './components/FeedbackView';
import { LibraryView } from './components/LibraryView';
import { PopQuizView } from './components/PopQuizView';
import { PreLandingView } from './components/PreLandingView';
import { ProtectedViewerWindow } from './components/ProtectedViewerWindow';
import { TopBar, type AppSection } from './components/TopBar';
import { WindowDock } from './components/WindowDock';
import {
  auth,
  isAdminUser,
  signInCommunityWithGoogle,
  signOutCommunity,
} from './firebase';
import {
  DRIVE_CONFIG,
  SUBJECT_MAP,
  getIcaiStudyMaterialUrl,
  hasPublicDriveConfiguration,
} from './config/driveConfig';
import { buildDemoArchives } from './data/seedArchive';
import {
  loadBundledSampleDescriptiveTest,
  SEED_DESCRIPTIVE_TESTS,
} from './data/seedDescriptive';
import { loadBundledSampleQuiz, SEED_QUIZZES } from './data/seedQuizzes';
import {
  fetchDriveArchives,
  fetchDriveDescriptiveTests,
  fetchDriveQuizzes,
} from './services/driveService';
import { getAccessToken, googleSignIn, initAuth, logoutGoogle } from './services/googleAuth';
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

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = useMemo(() => isAdminUser(communityUser), [communityUser]);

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

  // Mandatory sign-in handler invoked from PreLandingView CTAs
  const handleLandingSignInOrEnter = useCallback(
    async (targetSection: 'library' | 'feedback' = 'library') => {
      setLandingAuthError(null);
      if (communityUser) {
        handleDismissPreLanding(targetSection);
        return;
      }

      setIsSigningInApp(true);
      try {
        await signInCommunityWithGoogle();
        handleDismissPreLanding(targetSection);
      } catch (err) {
        const message =
          err instanceof Error && err.message.includes('popup-closed-by-user')
            ? 'Sign-in popup was closed before completing. Please sign in with Google to enter the Revision Hub.'
            : err instanceof Error
              ? err.message
              : 'Could not complete Google Sign-In. Please allow popups and try again.';
        setLandingAuthError(message);
      } finally {
        setIsSigningInApp(false);
      }
    },
    [communityUser, handleDismissPreLanding],
  );

  const handleSignOutApp = useCallback(async () => {
    setOpenWindows([]);
    setAudioQueueState((prev) => clearAudioQueue(prev));
    setSuggestionTarget(null);
    setAdminSuggestionsOpen(false);
    try {
      window.sessionStorage.removeItem(PRELANDING_DISMISSED_KEY);
    } catch {
      // Ignore storage errors
    }
    await signOutCommunity();
    setShowPreLanding(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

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

  // Track mandatory Firebase Auth user state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCommunityUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Sync public Drive folders & bundled sample quiz once signed in
  useEffect(() => {
    if (!communityUser) return;
    if (hasPublicDriveConfiguration()) {
      void syncFromDrive(null);
    }
  }, [communityUser, syncFromDrive]);

  useEffect(() => {
    if (!communityUser) return;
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
      if (standaloneParams || !communityUser || showPreLanding) return;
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
          : 'Google sign-in was cancelled or blocked by the browser popup settings.',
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
      if (artifact.category === 'module' || artifact.externalRedirectUrl) {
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
          (a) => a.category !== 'audio' && a.category !== 'module' && !a.externalRedirectUrl,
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
    const isUnhostableModule = fallbackCategory === 'module';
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
      drivePreviewUrl: isDriveSource && !isUnhostableModule ? buildDrivePreviewUrl(targetId) : null,
      externalRedirectUrl: isUnhostableModule
        ? getIcaiStudyMaterialUrl(standaloneParams.subjectId)
        : null,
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

  // Mandatory Sign-In Gate: unauthenticated visitors can ONLY view the landing page
  if (!communityUser) {
    return (
      <PreLandingView
        isSignedIn={false}
        isAuthLoading={isSigningInApp}
        authError={landingAuthError}
        onSignInOrEnter={(target) => void handleLandingSignInOrEnter(target)}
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
                (a) => a.category !== 'audio' && a.category !== 'module' && !a.externalRedirectUrl,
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
        userDisplayName={communityUser.displayName || communityUser.email}
        isAuthLoading={isSigningInApp}
        authError={landingAuthError}
        onSignInOrEnter={(target) => void handleLandingSignInOrEnter(target)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <TopBar
        activeSection={activeSection}
        activeSubjectName={activeSubject.name}
        onNavigate={handleNavigateSection}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchInputRef={searchInputRef}
        userDisplayName={communityUser.displayName || communityUser.email}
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
                await signInCommunityWithGoogle();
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
                await signInCommunityWithGoogle();
              }}
              onSignOutCommunity={handleSignOutApp}
            />
          )}

          {activeSection === 'descriptive' && (
            <DescriptiveLabView
              descriptiveTests={descriptiveTests}
              defaultSubjectId={selectedSubjectId}
              communityUser={communityUser}
              authReady={authReady}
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
              onClick={() => {
                setShowPreLanding(true);
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              About &amp; Disclaimer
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
    </div>
  );
}
