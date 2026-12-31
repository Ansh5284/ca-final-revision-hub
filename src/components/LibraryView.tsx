import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Check,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Headphones,
  Inbox,
  LayoutGrid,
  Lightbulb,
  ListPlus,
  LogOut,
  MonitorPlay,
  Play,
  RefreshCw,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ChapterGroup,
  RevisionArtifact,
  SubjectArchive,
  SubjectId,
} from '../types/archive';
import { isBareStandardsFolderPath } from '../utils/driveNormalizer';
import {
  matchesArtifactFilter,
  searchArchives,
  type ArtifactFilterMode,
} from '../utils/searchEngine';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LibraryViewProps {
  archives: SubjectArchive[];
  selectedSubjectId: SubjectId;
  onSelectSubject: (id: SubjectId) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onOpenArtifact: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  onQueueAudio: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  openArtifactIds: Set<string>;
  activeAudioId: string | null;
  queuedAudioIds: Set<string>;
  onSuggestChapter: (chapter: ChapterGroup, subjectName: string) => void;
  isAdmin: boolean;
  onOpenAdminSuggestions: () => void;
  isSyncingDrive: boolean;
  driveError: string | null;
  connectedUserEmail: string | null;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onRefreshDrive: () => void;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'Streamed';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatChapterSidebarTitle(chapter: ChapterGroup): string {
  if (chapter.sectionKind !== 'chapter') return chapter.title;
  if (chapter.chapterNumber !== null) {
    const prefix = chapter.partLabel?.includes('Part B')
      ? `Part B · Ch ${chapter.chapterNumber}`
      : `Ch ${chapter.chapterNumber}`;
    return `${prefix}. ${chapter.title}`;
  }
  return chapter.title;
}

function formatChapterHeading(chapter: ChapterGroup): string {
  if (chapter.sectionKind !== 'chapter') return chapter.title;
  if (chapter.chapterNumber !== null) {
    return `Chapter ${chapter.chapterNumber}. ${chapter.title}`;
  }
  return chapter.title;
}

function getCategoryVisualStyle(category: RevisionArtifact['category']): {
  boxClass: string;
  label: string;
} {
  switch (category) {
    case 'slides':
      return { boxClass: 'bg-indigo-50 text-indigo-600', label: 'Slide deck' };
    case 'infographic':
      return { boxClass: 'bg-emerald-50 text-emerald-600', label: 'Infographic' };
    case 'audio':
      return { boxClass: 'bg-violet-50 text-violet-600', label: 'Audio overview' };
    case 'video':
      return { boxClass: 'bg-rose-50 text-rose-600', label: 'Video overview' };
    case 'practice_qa':
      return { boxClass: 'bg-amber-50 text-amber-600', label: 'Practice Q&A' };
    case 'suggested_answers':
      return { boxClass: 'bg-slate-100 text-slate-700', label: 'Suggested Answers' };
    default:
      return { boxClass: 'bg-[#EFF6FF] text-[#2563EB]', label: 'Module & notes' };
  }
}

function CategoryGlyph({
  category,
  className = 'w-5 h-5',
}: {
  category: RevisionArtifact['category'];
  className?: string;
}) {
  if (category === 'slides') {
    return <MonitorPlay className={className} aria-hidden="true" />;
  }
  if (category === 'infographic') {
    return <BarChart3 className={className} aria-hidden="true" />;
  }
  if (category === 'audio') {
    return <Headphones className={className} aria-hidden="true" />;
  }
  if (category === 'video') {
    return <Film className={className} aria-hidden="true" />;
  }
  if (category === 'practice_qa') {
    return <ClipboardCheck className={className} aria-hidden="true" />;
  }
  if (category === 'module' || category === 'suggested_answers') {
    return <BookOpen className={className} aria-hidden="true" />;
  }
  return <FileText className={className} aria-hidden="true" />;
}

interface MaterialCardProps {
  artifact: RevisionArtifact;
  chapter: ChapterGroup;
  onPreview: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  onQueueAudio?: (artifact: RevisionArtifact, chapter: ChapterGroup) => void;
  isOpen?: boolean;
  isPlayingAudio?: boolean;
  isQueuedAudio?: boolean;
  variant?: 'default' | 'related';
  tourId?: string;
}

function MaterialCard({
  artifact,
  chapter,
  onPreview,
  onQueueAudio,
  isOpen = false,
  isPlayingAudio = false,
  isQueuedAudio = false,
  variant = 'default',
  tourId,
}: MaterialCardProps) {
  const visual = getCategoryVisualStyle(artifact.category);
  const sizeLabel = formatFileSize(artifact.sizeBytes);
  const isAudio = artifact.category === 'audio';
  const isMedia = isAudio || artifact.category === 'video';
  const externalModuleUrl = artifact.externalRedirectUrl || null;
  const isBareStandardRedirect = Boolean(
    externalModuleUrl && isBareStandardsFolderPath(artifact.folderBreadcrumb || []),
  );
  const durationLabel = artifact.demoContent?.durationLabel;
  const isActive = externalModuleUrl ? false : isAudio ? isPlayingAudio : isOpen;

  const actionLabel = isAudio
    ? isPlayingAudio
      ? 'Now playing'
      : 'Listen'
    : isOpen
      ? 'Focus window'
      : artifact.category === 'video'
        ? 'Watch'
        : 'Preview';

  return (
    <div
      data-tour={tourId}
      className={`bg-white border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-all shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm ${
        isActive
          ? 'border-[#2563EB] ring-1 ring-[#2563EB]/20'
          : variant === 'related'
            ? 'border-slate-200/90 hover:border-blue-200'
            : 'border-slate-200 hover:border-blue-300'
      }`}
    >
      <div className="flex items-start gap-3.5 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${visual.boxClass}`}
        >
          <CategoryGlyph category={artifact.category} className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h4
            title={artifact.title}
            className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2"
          >
            {artifact.title}
          </h4>
          <p className="text-xs text-slate-500 mt-1 tabular-nums truncate">
            {externalModuleUrl ? (
              <>
                <span>{isBareStandardRedirect ? 'ICAI Bare Standard' : 'ICAI Study Module'}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono text-[#2563EB]">icai.org</span>
                {artifact.subTopic ? ` · ${artifact.subTopic}` : ''}
              </>
            ) : (
              <>
                <span>{visual.label}</span>
                {durationLabel && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">{durationLabel}</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span className="font-mono">{sizeLabel}</span>
                {artifact.subTopic ? ` · ${artifact.subTopic}` : ''}
              </>
            )}
          </p>
        </div>
      </div>

      {externalModuleUrl ? (
        <a
          href={externalModuleUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${artifact.title} on official ICAI portal`}
          title={
            isBareStandardRedirect
              ? 'Official ICAI Bare Standards are not hosted here — opens official ICAI page'
              : 'ICAI study modules are not hosted here — opens official ICAI Study Material page'
          }
          className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            variant === 'related'
              ? 'bg-slate-50 hover:bg-[#EFF6FF] text-[#2563EB] border border-slate-200 hover:border-blue-200'
              : 'bg-slate-900 hover:bg-slate-800 text-white'
          }`}
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Open on ICAI</span>
        </a>
      ) : isAudio && onQueueAudio ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPreview(artifact, chapter)}
            aria-label={`${actionLabel} ${artifact.title}`}
            className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
              isPlayingAudio
                ? 'bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] border border-blue-200'
                : variant === 'related'
                  ? 'bg-slate-50 hover:bg-[#EFF6FF] text-[#2563EB] border border-slate-200 hover:border-blue-200'
                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
            }`}
          >
            {isPlayingAudio ? (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{actionLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => onQueueAudio(artifact, chapter)}
            aria-label={
              isQueuedAudio ? `${artifact.title} is in queue` : `Queue ${artifact.title}`
            }
            title={isQueuedAudio ? 'Already in audio queue' : 'Add to background audio queue'}
            className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              isQueuedAudio
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-blue-200 hover:text-[#2563EB]'
            }`}
          >
            {isQueuedAudio ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Queued</span>
              </>
            ) : (
              <>
                <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Queue</span>
              </>
            )}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onPreview(artifact, chapter)}
          aria-label={`${actionLabel} ${artifact.title}`}
          className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            isOpen
              ? 'bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] border border-blue-200'
              : variant === 'related'
                ? 'bg-slate-50 hover:bg-[#EFF6FF] text-[#2563EB] border border-slate-200 hover:border-blue-200'
                : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
          }`}
        >
          {isMedia ? (
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{actionLabel}</span>
        </button>
      )}
    </div>
  );
}

export function LibraryView({
  archives,
  selectedSubjectId,
  onSelectSubject,
  searchQuery,
  onSearchQueryChange,
  onOpenArtifact,
  onQueueAudio,
  openArtifactIds,
  activeAudioId,
  queuedAudioIds,
  onSuggestChapter,
  isAdmin,
  onOpenAdminSuggestions,
  isSyncingDrive,
  driveError,
  connectedUserEmail,
  onSignInGoogle,
  onSignOutGoogle,
  onRefreshDrive,
}: LibraryViewProps) {
  const [selectedChapterKey, setSelectedChapterKey] = useState<string>('all');
  const [artifactFilter, setArtifactFilter] = useState<ArtifactFilterMode>('all');

  // Reset selected chapter & filter whenever switching subjects
  useEffect(() => {
    setSelectedChapterKey('all');
    setArtifactFilter('all');
  }, [selectedSubjectId]);

  const activeArchive = useMemo(
    () => archives.find((a) => a.meta.id === selectedSubjectId) || archives[0],
    [archives, selectedSubjectId],
  );

  const isSearching = searchQuery.trim().length > 0;

  // Subject-exclusive search: strictly scoped to the currently active subject tab
  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    return searchArchives(archives, searchQuery, {
      subjectFilter: activeArchive.meta.id,
      artifactFilter,
    });
  }, [archives, activeArchive.meta.id, isSearching, searchQuery, artifactFilter]);

  // Split sidebar entries into real syllabus Chapters vs Exam/Practice sections
  const { syllabusChapters, resourceSections } = useMemo(() => {
    const syllabus: ChapterGroup[] = [];
    const resources: ChapterGroup[] = [];
    for (const ch of activeArchive.chapters) {
      if (ch.sectionKind === 'chapter') {
        syllabus.push(ch);
      } else {
        resources.push(ch);
      }
    }
    return { syllabusChapters: syllabus, resourceSections: resources };
  }, [activeArchive.chapters]);

  // Filter counts computed dynamically for the currently active scope (all chapters OR selected chapter)
  const scopedChapters = useMemo(() => {
    if (selectedChapterKey === 'all') return activeArchive.chapters;
    return activeArchive.chapters.filter((ch) => ch.chapterKey === selectedChapterKey);
  }, [activeArchive.chapters, selectedChapterKey]);

  // Detect whether the active subject has any discovered audio or video media files
  const subjectMediaTotals = useMemo(() => {
    let audio = 0;
    let video = 0;
    for (const ch of activeArchive.chapters) {
      audio += ch.audioOverviews.length;
      video += ch.videoOverviews.length;
    }
    return { audio, video };
  }, [activeArchive.chapters]);

  const filterCounts = useMemo(() => {
    let all = 0;
    let slides = 0;
    let infographic = 0;
    let audio = 0;
    let video = 0;
    let moduleCount = 0;
    let practiceQa = 0;

    for (const ch of scopedChapters) {
      for (const art of ch.allArtifacts) {
        all += 1;
        if (art.category === 'slides') slides += 1;
        else if (art.category === 'infographic') infographic += 1;
        else if (art.category === 'audio') audio += 1;
        else if (art.category === 'video') video += 1;
        else if (art.category === 'module' || art.category === 'suggested_answers') moduleCount += 1;
        else if (art.category === 'practice_qa') practiceQa += 1;
      }
    }

    return {
      all,
      slides,
      infographic,
      audio,
      video,
      module: moduleCount,
      practice_qa: practiceQa,
    };
  }, [scopedChapters]);

  const visibleChapters = useMemo(() => {
    return scopedChapters
      .map((ch) => {
        const filteredArtifacts = ch.allArtifacts.filter((a) =>
          matchesArtifactFilter(a, artifactFilter),
        );
        return { chapter: ch, filteredArtifacts };
      })
      .filter((entry) => entry.filteredArtifacts.length > 0);
  }, [scopedChapters, artifactFilter]);

  const filterButtons = useMemo(() => {
    const base: Array<{
      id: ArtifactFilterMode;
      label: string;
      count: number;
      icon: typeof LayoutGrid;
    }> = [
      { id: 'all', label: 'All', count: filterCounts.all, icon: LayoutGrid },
      { id: 'slides', label: 'Slide decks', count: filterCounts.slides, icon: MonitorPlay },
      { id: 'infographic', label: 'Infographics', count: filterCounts.infographic, icon: BarChart3 },
    ];
    if (subjectMediaTotals.audio > 0) {
      base.push({
        id: 'audio',
        label: 'Audio overviews',
        count: filterCounts.audio,
        icon: Headphones,
      });
    }
    if (subjectMediaTotals.video > 0) {
      base.push({
        id: 'video',
        label: 'Video overviews',
        count: filterCounts.video,
        icon: Film,
      });
    }
    base.push(
      { id: 'module', label: 'Modules & notes', count: filterCounts.module, icon: BookOpen },
      {
        id: 'practice_qa',
        label: 'Practice Q&A',
        count: filterCounts.practice_qa,
        icon: ClipboardCheck,
      },
    );
    return base;
  }, [filterCounts, subjectMediaTotals]);

  const isLiveDrive =
    activeArchive.source === 'drive_public' || activeArchive.source === 'drive_oauth';

  return (
    <div className="min-h-full">
      {/* Subject Switcher & Drive Sync Bar */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* 5 Subject Tabs */}
          <div
            role="tablist"
            aria-label="CA Final Subjects"
            data-tour="library-subjects"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 -mx-1 px-1"
          >
            {archives.map((archive) => {
              const isSelected = archive.meta.id === activeArchive.meta.id;
              return (
                <button
                  key={archive.meta.id}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => onSelectSubject(archive.meta.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                    isSelected
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span>{archive.meta.name}</span>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isSelected ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {archive.totalArtifacts}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right: View-Only Assurance, Admin Suggestions Trigger & Drive Connection */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View-only · No downloads</span>
            </span>

            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdminSuggestions}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-[#EFF6FF] hover:text-[#2563EB] hover:border-blue-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Suggestions Inbox</span>
              </button>
            )}

            {connectedUserEmail ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRefreshDrive}
                  disabled={isSyncingDrive}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncingDrive ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isSyncingDrive ? 'Syncing...' : 'Refresh Drive'}</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              </div>
            ) : !isLiveDrive ? (
              <GoogleSignInButton
                onClick={onSignInGoogle}
                disabled={isSyncingDrive}
                label={isSyncingDrive ? 'Connecting...' : 'Connect Drive'}
              />
            ) : (
              <button
                type="button"
                onClick={onRefreshDrive}
                disabled={isSyncingDrive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingDrive ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isSyncingDrive ? 'Syncing...' : 'Sync Drive'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {driveError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
          <div
            role="alert"
            className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900"
          >
            Drive sync notice: {driveError}
          </div>
        </div>
      )}

      {/* MAIN CONTENT: GLOBAL SEARCH RESULTS OR 2-COLUMN FR-REVISIONS WORKSPACE */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isSearching ? (
          <section aria-label="Search results" className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#2563EB]">
                  Subject-exclusive search · {activeArchive.meta.name}
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                  Search results in {activeArchive.meta.name} for &ldquo;{searchQuery.trim()}&rdquo;
                </h1>
                <p className="text-sm text-slate-500 mt-1 tabular-nums">
                  {searchResults.length}{' '}
                  {searchResults.length === 1 ? 'chapter matched' : 'chapters matched'} — switch
                  subject tabs above to search another paper.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onSearchQueryChange('');
                    setArtifactFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear search</span>
                </button>
              </div>
            </div>

            {searchResults.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                <p className="text-lg font-bold text-slate-900">
                  No matching chapters, standards, or files in {activeArchive.meta.name}
                </p>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Search is scoped strictly to{' '}
                  <span className="font-semibold text-slate-700">{activeArchive.meta.name}</span>.
                  Try another keyword or switch to another subject tab above.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onSearchQueryChange('');
                    setArtifactFilter('all');
                  }}
                  className="mt-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors"
                >
                  Back to {activeArchive.meta.name} chapters
                </button>
              </div>
            ) : (
              <div className="space-y-8">
                {searchResults.map((group) => (
                  <article
                    key={`${group.subjectId}-${group.chapter.chapterKey}`}
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                      <div>
                        <p className="text-xs font-medium text-[#2563EB]">
                          {group.subjectName}
                          {group.chapter.standards.length > 0 && (
                            <span className="text-slate-400 font-mono">
                              {' '}
                              · {group.chapter.standards.join(' / ')}
                            </span>
                          )}
                        </p>
                        <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                          {formatChapterHeading(group.chapter)}
                        </h2>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {group.matchedArtifacts.length} direct ·{' '}
                          {group.relatedChapterArtifacts.length} related
                        </span>
                        <button
                          type="button"
                          onClick={() => onSuggestChapter(group.chapter, group.subjectName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-[#2563EB] hover:border-blue-200 hover:bg-[#EFF6FF]/60 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Suggest</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {group.matchedArtifacts.map((artifact) => (
                        <MaterialCard
                          key={artifact.id}
                          artifact={artifact}
                          chapter={group.chapter}
                          onPreview={onOpenArtifact}
                          onQueueAudio={onQueueAudio}
                          isOpen={openArtifactIds.has(artifact.id)}
                          isPlayingAudio={activeAudioId === artifact.id}
                          isQueuedAudio={queuedAudioIds.has(artifact.id)}
                        />
                      ))}
                    </div>

                    {group.relatedChapterArtifacts.length > 0 && (
                      <div className="space-y-2.5 pt-1">
                        <p className="text-xs font-semibold text-slate-500">
                          Other materials in this chapter ({group.relatedChapterArtifacts.length})
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {group.relatedChapterArtifacts.map((sibling) => (
                            <MaterialCard
                              key={sibling.id}
                              artifact={sibling}
                              chapter={group.chapter}
                              onPreview={onOpenArtifact}
                              onQueueAudio={onQueueAudio}
                              isOpen={openArtifactIds.has(sibling.id)}
                              isPlayingAudio={activeAudioId === sibling.id}
                              isQueuedAudio={queuedAudioIds.has(sibling.id)}
                              variant="related"
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          /* 2-COLUMN FR-REVISIONS LAYOUT: STICKY LEFT CHAPTER SIDEBAR + RIGHT FILTER BAR & 3-COL CARD GRID */
          <div className="flex flex-col lg:flex-row gap-8 items-start">
            {/* LEFT SIDEBAR (Desktop) */}
            <aside
              aria-label="Chapters navigation"
              className="hidden lg:block w-64 shrink-0 sticky top-20 self-start max-h-[calc(100vh-6rem)] overflow-y-auto pr-1"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-2">
                Chapters
              </p>

              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedChapterKey('all')}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm transition-colors text-left ${
                    selectedChapterKey === 'all'
                      ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate">All chapters</span>
                  <span
                    className={`text-xs font-mono tabular-nums shrink-0 ${
                      selectedChapterKey === 'all' ? 'text-[#2563EB]' : 'text-slate-400'
                    }`}
                  >
                    {activeArchive.totalArtifacts}
                  </span>
                </button>

                {syllabusChapters.map((ch) => {
                  const isActive = selectedChapterKey === ch.chapterKey;
                  const label = formatChapterSidebarTitle(ch);
                  return (
                    <button
                      key={ch.chapterKey}
                      type="button"
                      title={label}
                      onClick={() => setSelectedChapterKey(ch.chapterKey)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm transition-colors text-left ${
                        isActive
                          ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate">{label}</span>
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 ${
                          isActive ? 'text-[#2563EB]' : 'text-slate-400'
                        }`}
                      >
                        {ch.allArtifacts.length}
                      </span>
                    </button>
                  );
                })}
              </div>

              {resourceSections.length > 0 && (
                <div className="mt-5 pt-4 border-t border-slate-200 space-y-0.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-2">
                    Exam &amp; Practice
                  </p>
                  {resourceSections.map((sec) => {
                    const isActive = selectedChapterKey === sec.chapterKey;
                    return (
                      <button
                        key={sec.chapterKey}
                        type="button"
                        title={sec.title}
                        onClick={() => setSelectedChapterKey(sec.chapterKey)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm transition-colors text-left ${
                          isActive
                            ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">{sec.title}</span>
                        <span
                          className={`text-xs font-mono tabular-nums shrink-0 ${
                            isActive ? 'text-[#2563EB]' : 'text-slate-400'
                          }`}
                        >
                          {sec.allArtifacts.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* RIGHT MAIN CONTENT PANE */}
            <div className="flex-1 min-w-0 w-full space-y-6">
              {/* Mobile Chapter Selector */}
              {activeArchive.chapters.length > 0 && (
                <div className="lg:hidden">
                  <label htmlFor="mobile-chapter-select" className="sr-only">
                    Jump to chapter
                  </label>
                  <select
                    id="mobile-chapter-select"
                    value={selectedChapterKey}
                    onChange={(e) => setSelectedChapterKey(e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="all">
                      All chapters ({activeArchive.totalArtifacts} items)
                    </option>
                    {activeArchive.chapters.map((ch) => (
                      <option key={ch.chapterKey} value={ch.chapterKey}>
                        {formatChapterSidebarTitle(ch)} ({ch.allArtifacts.length})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Interactive Category Filter Row (matching fr-revisions) */}
              {activeArchive.totalArtifacts > 0 && (
                <div
                  role="group"
                  aria-label="Filter materials by type"
                  data-tour="library-filters"
                  className="flex flex-wrap items-center gap-2"
                >
                  {filterButtons.map((btn) => {
                    const Icon = btn.icon;
                    const isActive = artifactFilter === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => setArtifactFilter(btn.id)}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-medium border transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                          isActive
                            ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-500'}`}
                          aria-hidden="true"
                        />
                        <span>{btn.label}</span>
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            isActive ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {btn.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Empty Folder State OR Chapter Sections */}
              {activeArchive.chapters.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 sm:p-14 text-center space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] text-[#2563EB] mx-auto flex items-center justify-center">
                    <FolderOpen className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 max-w-lg mx-auto">
                    <h2 className="text-lg font-bold text-slate-900">
                      {activeArchive.meta.name} folder is ready for materials
                    </h2>
                    <p className="text-sm leading-relaxed text-slate-500">
                      As soon as modules, revision slides, infographics, or practice papers are
                      added to this Google Drive folder, they will organize chapter-wise here
                      automatically.
                    </p>
                  </div>
                </div>
              ) : visibleChapters.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                  <p className="text-base font-semibold text-slate-900">
                    No materials match this filter in the selected view
                  </p>
                  <button
                    type="button"
                    onClick={() => setArtifactFilter('all')}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors"
                  >
                    Show all materials
                  </button>
                </div>
              ) : (
                <div className="space-y-10">
                  {(() => {
                    let assignedFirstCard = false;
                    let assignedAudioCard = false;
                    const getCardTourId = (artifact: RevisionArtifact): string | undefined => {
                      if (artifact.category === 'audio' && !assignedAudioCard) {
                        assignedAudioCard = true;
                        return 'library-audio-card';
                      }
                      if (
                        !assignedFirstCard &&
                        artifact.category !== 'audio' &&
                        !artifact.externalRedirectUrl
                      ) {
                        assignedFirstCard = true;
                        return 'library-first-card';
                      }
                      return undefined;
                    };

                    return visibleChapters.map(({ chapter, filteredArtifacts }, chapterIdx) => {
                    const modGroup = filteredArtifacts.filter(
                      (a) => a.category === 'module' || a.category === 'suggested_answers',
                    );
                    const slideGroup = filteredArtifacts.filter((a) => a.category === 'slides');
                    const infoGroup = filteredArtifacts.filter((a) => a.category === 'infographic');
                    const audioGroup = filteredArtifacts.filter((a) => a.category === 'audio');
                    const videoGroup = filteredArtifacts.filter((a) => a.category === 'video');
                    const practiceGroup = filteredArtifacts.filter(
                      (a) => a.category === 'practice_qa',
                    );
                    const otherGroup = filteredArtifacts.filter((a) => a.category === 'other');

                    const subGroups: Array<{
                      key: string;
                      label: string;
                      icon: typeof BookOpen;
                      items: RevisionArtifact[];
                    }> = [
                      {
                        key: 'modules',
                        label:
                          chapter.sectionKind === 'suggested_answers'
                            ? 'ICAI Suggested Answers'
                            : 'Modules & notes',
                        icon: BookOpen,
                        items: modGroup,
                      },
                      {
                        key: 'slides',
                        label: 'Slide decks',
                        icon: MonitorPlay,
                        items: slideGroup,
                      },
                      {
                        key: 'infographics',
                        label: 'Infographics',
                        icon: BarChart3,
                        items: infoGroup,
                      },
                      {
                        key: 'audio',
                        label: 'Audio overviews',
                        icon: Headphones,
                        items: audioGroup,
                      },
                      {
                        key: 'video',
                        label: 'Video overviews',
                        icon: Film,
                        items: videoGroup,
                      },
                      {
                        key: 'practice',
                        label: 'Practice Q&A',
                        icon: ClipboardCheck,
                        items: practiceGroup,
                      },
                      {
                        key: 'other',
                        label: 'Additional resources',
                        icon: FileText,
                        items: otherGroup,
                      },
                    ].filter((g) => g.items.length > 0);

                    return (
                      <section
                        key={chapter.chapterKey}
                        aria-labelledby={`ch-heading-${chapter.chapterKey}`}
                        className="space-y-4"
                      >
                        {/* Chapter Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                              <h2
                                id={`ch-heading-${chapter.chapterKey}`}
                                className="text-xl font-bold text-slate-900 tracking-tight"
                              >
                                {formatChapterHeading(chapter)}
                              </h2>
                              {chapter.partLabel && (
                                <span className="text-xs font-medium text-[#2563EB]">
                                  {chapter.partLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <span>
                                {filteredArtifacts.length}{' '}
                                {filteredArtifacts.length === 1 ? 'item' : 'items'}
                              </span>
                              {chapter.standards.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-slate-600">
                                    {chapter.standards.slice(0, 6).join(' / ')}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>

                          <button
                            type="button"
                            data-tour={chapterIdx === 0 ? 'library-suggest-btn' : undefined}
                            onClick={() => onSuggestChapter(chapter, activeArchive.meta.name)}
                            aria-label={`Submit private suggestion for ${chapter.title}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-[#2563EB] hover:border-blue-200 hover:bg-[#EFF6FF]/60 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Suggest</span>
                          </button>
                        </div>

                        {/* Material Grid: unified 3-column grid for compact chapters, sub-grouped headers for large chapters */}
                        {subGroups.length <= 1 || filteredArtifacts.length <= 6 ? (
                          <div
                            data-tour={chapterIdx === 0 ? 'library-cards-grid' : undefined}
                            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4"
                          >
                            {filteredArtifacts.map((artifact) => (
                              <MaterialCard
                                key={artifact.id}
                                artifact={artifact}
                                chapter={chapter}
                                onPreview={onOpenArtifact}
                                onQueueAudio={onQueueAudio}
                                isOpen={openArtifactIds.has(artifact.id)}
                                isPlayingAudio={activeAudioId === artifact.id}
                                isQueuedAudio={queuedAudioIds.has(artifact.id)}
                                tourId={getCardTourId(artifact)}
                              />
                            ))}
                          </div>
                        ) : (
                          <div
                            data-tour={chapterIdx === 0 ? 'library-cards-grid' : undefined}
                            className="space-y-5"
                          >
                            {subGroups.map((sg) => {
                              const SubIcon = sg.icon;
                              return (
                                <div key={sg.key} className="space-y-3">
                                  <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                                    <SubIcon
                                      className="w-3.5 h-3.5 text-slate-400"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {sg.label} ({sg.items.length})
                                    </span>
                                  </h3>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                                    {sg.items.map((artifact) => (
                                      <MaterialCard
                                        key={artifact.id}
                                        artifact={artifact}
                                        chapter={chapter}
                                        onPreview={onOpenArtifact}
                                        onQueueAudio={onQueueAudio}
                                        isOpen={openArtifactIds.has(artifact.id)}
                                        isPlayingAudio={activeAudioId === artifact.id}
                                        isQueuedAudio={queuedAudioIds.has(artifact.id)}
                                        tourId={getCardTourId(artifact)}
                                      />
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  });
                  })()}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
