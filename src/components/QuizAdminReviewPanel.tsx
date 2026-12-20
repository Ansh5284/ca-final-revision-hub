import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  PenSquare,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { SUBJECT_MAP } from '../config/driveConfig';
import type {
  QuestionRemarkSourceMode,
  QuestionRemarkType,
  QuestionReportStatus,
  QuizQuestionRemarkRecord,
  QuizQuestionReportRecord,
} from '../types/archive';
import { formatIsoDateReadable } from '../utils/quizCalendar';
import {
  QUESTION_ISSUE_CATEGORY_LABELS,
  QUESTION_REMARK_TYPE_LABELS,
  QUESTION_REVIEW_LIMITS,
} from '../utils/quizReviewValidation';

export interface AcceptAndPublishPayload {
  report: QuizQuestionReportRecord;
  remarkType: QuestionRemarkType;
  remarkText: string;
  sourceMode: QuestionRemarkSourceMode;
  creditReporter: boolean;
  isActive: boolean;
  adminResolutionNote: string;
}

interface QuizAdminReviewPanelProps {
  reports: QuizQuestionReportRecord[];
  remarksByQuestionKey: Record<string, QuizQuestionRemarkRecord>;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onAcceptAndPublish: (payload: AcceptAndPublishPayload) => Promise<void>;
  onResolveStatusOnly: (params: {
    reportId: string;
    status: QuestionReportStatus;
    adminResolutionNote: string;
  }) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  onUpdateRemark: (params: {
    remark: QuizQuestionRemarkRecord;
    remarkType: QuestionRemarkType;
    remarkText: string;
    isActive: boolean;
  }) => Promise<void>;
  onDeleteRemark: (questionKey: string) => Promise<void>;
}

type AdminSubTab = 'reports' | 'remarks';
type ReportFilter = 'pending' | 'accepted' | 'dismissed' | 'all';

export function QuizAdminReviewPanel({
  reports,
  remarksByQuestionKey,
  loading,
  onRefresh,
  onAcceptAndPublish,
  onResolveStatusOnly,
  onDeleteReport,
  onUpdateRemark,
  onDeleteRemark,
}: QuizAdminReviewPanelProps) {
  const [subTab, setSubTab] = useState<AdminSubTab>('reports');
  const [statusFilter, setStatusFilter] = useState<ReportFilter>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null);

  // Active moderation composer for a specific report
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<QuestionRemarkSourceMode>('user_verified');
  const [remarkType, setRemarkType] = useState<QuestionRemarkType>('clarification');
  const [remarkText, setRemarkText] = useState('');
  const [creditReporter, setCreditReporter] = useState(true);
  const [resolutionNote, setResolutionNote] = useState('');

  // Dismiss note inline state
  const [dismissingReportId, setDismissingReportId] = useState<string | null>(null);
  const [dismissReason, setDismissReason] = useState('');

  // Published remark direct editor
  const [editingRemarkKey, setEditingRemarkKey] = useState<string | null>(null);
  const [editRemarkType, setEditRemarkType] = useState<QuestionRemarkType>('clarification');
  const [editRemarkText, setEditRemarkText] = useState('');
  const [editRemarkActive, setEditRemarkActive] = useState(true);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let accepted = 0;
    let dismissed = 0;
    for (const r of reports) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'accepted') accepted += 1;
      else dismissed += 1;
    }
    return { pending, accepted, dismissed, all: reports.length };
  }, [reports]);

  const filteredReports = useMemo(() => {
    if (statusFilter === 'all') return reports;
    return reports.filter((r) => r.status === statusFilter);
  }, [reports, statusFilter]);

  const allRemarks = useMemo(
    () =>
      Object.values(remarksByQuestionKey).sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [remarksByQuestionKey],
  );

  const openAcceptComposer = (report: QuizQuestionReportRecord) => {
    setDismissingReportId(null);
    setPanelError(null);
    setPanelSuccess(null);
    if (reviewingReportId === report.id) {
      setReviewingReportId(null);
      return;
    }
    const existingRemark = remarksByQuestionKey[report.questionKey];
    setReviewingReportId(report.id);

    if (existingRemark) {
      setSourceMode('admin_modified');
      setRemarkType(existingRemark.remarkType);
      setRemarkText(existingRemark.remarkText);
      setCreditReporter(Boolean(existingRemark.creditedUserName));
    } else {
      setSourceMode('user_verified');
      setRemarkType(
        report.issueCategory === 'wrong_answer' || report.issueCategory === 'calculation_error'
          ? 'answer_correction'
          : report.issueCategory === 'outdated_law'
            ? 'exception'
            : 'clarification',
      );
      setRemarkText(report.concernText);
      setCreditReporter(true);
    }
    setResolutionNote('');
  };

  const handleSourceModeChange = (
    nextMode: QuestionRemarkSourceMode,
    report: QuizQuestionReportRecord,
  ) => {
    setSourceMode(nextMode);
    if (nextMode === 'user_verified') {
      setRemarkText(report.concernText);
      setCreditReporter(true);
    } else if (nextMode === 'admin_custom') {
      setCreditReporter(false);
    }
  };

  const handlePublishClick = async (report: QuizQuestionReportRecord) => {
    setBusyId(report.id);
    setPanelError(null);
    setPanelSuccess(null);
    try {
      await onAcceptAndPublish({
        report,
        remarkType,
        remarkText,
        sourceMode,
        creditReporter,
        isActive: true,
        adminResolutionNote:
          resolutionNote.trim() || 'Accepted and published as verified remark on this question.',
      });
      setReviewingReportId(null);
      setPanelSuccess(
        `Verified remark published on ${report.questionNo} (${formatIsoDateReadable(report.quizDate)}). All users will now see it across Date, Chapter, and Random quizzes.`,
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not publish verified remark.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptWithoutChangingRemark = async (report: QuizQuestionReportRecord) => {
    setBusyId(report.id);
    setPanelError(null);
    setPanelSuccess(null);
    try {
      await onResolveStatusOnly({
        reportId: report.id,
        status: 'accepted',
        adminResolutionNote:
          resolutionNote.trim() ||
          'Accepted — covered by the existing official remark on this question.',
      });
      setReviewingReportId(null);
      setPanelSuccess(`Marked ${report.questionNo} report as accepted without duplicating remarks.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not update report status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissSubmit = async (report: QuizQuestionReportRecord) => {
    setBusyId(report.id);
    setPanelError(null);
    setPanelSuccess(null);
    try {
      await onResolveStatusOnly({
        reportId: report.id,
        status: 'dismissed',
        adminResolutionNote:
          dismissReason.trim() || 'Verified against ICAI module — existing answer is accurate.',
      });
      setDismissingReportId(null);
      setDismissReason('');
      setPanelSuccess(`Dismissed concern on ${report.questionNo}.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not dismiss report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteReportClick = async (reportId: string) => {
    setBusyId(reportId);
    setPanelError(null);
    try {
      await onDeleteReport(reportId);
      setConfirmDeleteId(null);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not delete report.');
    } finally {
      setBusyId(null);
    }
  };

  const openRemarkEditor = (remark: QuizQuestionRemarkRecord) => {
    if (editingRemarkKey === remark.questionKey) {
      setEditingRemarkKey(null);
      return;
    }
    setEditingRemarkKey(remark.questionKey);
    setEditRemarkType(remark.remarkType);
    setEditRemarkText(remark.remarkText);
    setEditRemarkActive(remark.isActive);
  };

  const handleSaveRemarkEdit = async (remark: QuizQuestionRemarkRecord) => {
    setBusyId(remark.questionKey);
    setPanelError(null);
    setPanelSuccess(null);
    try {
      await onUpdateRemark({
        remark,
        remarkType: editRemarkType,
        remarkText: editRemarkText,
        isActive: editRemarkActive,
      });
      setEditingRemarkKey(null);
      setPanelSuccess(`Updated official remark for ${remark.questionNo}.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not update remark.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRemarkVisibility = async (remark: QuizQuestionRemarkRecord) => {
    setBusyId(remark.questionKey);
    setPanelError(null);
    try {
      await onUpdateRemark({
        remark,
        remarkType: remark.remarkType,
        remarkText: remark.remarkText,
        isActive: !remark.isActive,
      });
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not toggle remark visibility.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRemarkClick = async (questionKey: string) => {
    setBusyId(questionKey);
    setPanelError(null);
    try {
      await onDeleteRemark(questionKey);
      setConfirmDeleteId(null);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not delete remark.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" aria-hidden="true" />
            <span>Admin Question Review &amp; Official Remarks</span>
          </h2>
          <p className="text-xs text-slate-600 max-w-2xl">
            Verify student-reported concerns on AI-generated questions. Publish one clean,
            curated remark per question — using the student&apos;s wording, an edited version, or
            your own admin clarification — so duplicate reports never clutter the quiz.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{loading ? 'Refreshing...' : 'Refresh Queue'}</span>
        </button>
      </div>

      {/* Top Sub-tabs: Student Reports vs Published Remarks */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('reports')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'reports'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student Concerns ({counts.pending} pending)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('remarks')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'remarks'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Published Remarks ({allRemarks.length})
          </button>
        </div>

        {subTab === 'reports' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'pending', label: `Pending (${counts.pending})` },
                { id: 'accepted', label: `Accepted (${counts.accepted})` },
                { id: 'dismissed', label: `Dismissed (${counts.dismissed})` },
                { id: 'all', label: `All (${counts.all})` },
              ] as Array<{ id: ReportFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {panelSuccess && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{panelSuccess}</span>
        </div>
      )}

      {panelError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-800"
        >
          {panelError}
        </div>
      )}

      {/* SUB-TAB 1: STUDENT REPORTS MODERATION QUEUE */}
      {subTab === 'reports' ? (
        filteredReports.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <Flag className="w-6 h-6 text-slate-300 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">
              No {statusFilter === 'all' ? '' : statusFilter} question concerns right now.
            </p>
            <p className="text-xs text-slate-500">
              When students report an issue on any quiz question, it appears here for your review.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredReports.map((report) => {
              const subj = SUBJECT_MAP[report.subjectId];
              const existingRemark = remarksByQuestionKey[report.questionKey];
              const isReviewing = reviewingReportId === report.id;
              const isDismissing = dismissingReportId === report.id;
              const isBusy = busyId === report.id;

              return (
                <article key={report.id} className="py-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-mono text-slate-500 tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {subj?.shortName || report.subjectId.toUpperCase()} · {report.questionNo}
                        </span>{' '}
                        · {formatIsoDateReadable(report.quizDate)}
                        {report.standardRef ? ` · ${report.standardRef}` : ''} ·{' '}
                        <span
                          className={
                            report.status === 'pending'
                              ? 'text-amber-700 font-semibold'
                              : report.status === 'accepted'
                                ? 'text-emerald-700 font-semibold'
                                : 'text-slate-500 font-semibold'
                          }
                        >
                          {report.status === 'pending'
                            ? 'Pending Review'
                            : report.status === 'accepted'
                              ? 'Accepted'
                              : 'Dismissed'}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 line-clamp-2">
                        Question: &ldquo;{report.questionSnippet}&rdquo;
                      </p>
                    </div>

                    <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                      By {report.reporterName} ·{' '}
                      {new Date(report.createdAtMs).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  </div>

                  {/* Student's Concern Box */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
                    <p className="text-[11px] font-semibold text-slate-600">
                      {QUESTION_ISSUE_CATEGORY_LABELS[report.issueCategory]}
                    </p>
                    <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {report.concernText}
                    </p>
                    {report.adminResolutionNote && (
                      <p className="text-xs text-slate-500 pt-1">
                        Resolution note: {report.adminResolutionNote}
                      </p>
                    )}
                  </div>

                  {/* Indicator if an official remark already exists on this question */}
                  {existingRemark && (
                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-3 py-2 text-xs text-amber-950">
                      <span className="font-semibold">
                        Existing official remark on {report.questionNo}:
                      </span>{' '}
                      {existingRemark.remarkText}
                    </div>
                  )}

                  {/* Admin Action Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openAcceptComposer(report)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isReviewing
                          ? 'Close Composer'
                          : existingRemark
                            ? 'Accept & Update Remark'
                            : 'Accept & Publish Remark'}
                      </span>
                    </button>

                    {existingRemark && report.status === 'pending' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAcceptWithoutChangingRemark(report)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <span>Accept (Keep Existing Remark)</span>
                      </button>
                    )}

                    {report.status !== 'dismissed' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setReviewingReportId(null);
                          setDismissingReportId(isDismissing ? null : report.id);
                          setDismissReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Dismiss</span>
                      </button>
                    )}

                    {confirmDeleteId === report.id ? (
                      <span className="inline-flex items-center gap-2 text-xs ml-auto">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteReportClick(report.id)}
                          className="font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(report.id)}
                        aria-label={`Delete report from ${report.reporterName}`}
                        className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Inline Accept & Curate Official Remark Composer */}
                  {isReviewing && (
                    <div className="rounded-xl bg-blue-50/40 border border-blue-200 p-4 space-y-3.5">
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-slate-900">
                          Choose what students will see on {report.questionNo}:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { id: 'user_verified', label: "Show Student's Remark" },
                              { id: 'admin_modified', label: "Edit Student's Remark" },
                              { id: 'admin_custom', label: 'Write My Own Admin Remark' },
                            ] as Array<{ id: QuestionRemarkSourceMode; label: string }>
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => handleSourceModeChange(mode.id, report)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                sourceMode === mode.id
                                  ? 'bg-[#2563EB] text-white'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="space-y-1">
                          <label
                            htmlFor={`pub-type-${report.id}`}
                            className="block text-[11px] font-semibold text-slate-700"
                          >
                            Remark Label
                          </label>
                          <select
                            id={`pub-type-${report.id}`}
                            value={remarkType}
                            onChange={(e) =>
                              setRemarkType(e.target.value as QuestionRemarkType)
                            }
                            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                          >
                            {Object.entries(QUESTION_REMARK_TYPE_LABELS).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {sourceMode !== 'admin_custom' && (
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pt-4 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={creditReporter}
                              onChange={(e) => setCreditReporter(e.target.checked)}
                              className="rounded border-slate-300 text-[#2563EB]"
                            />
                            <span>Credit &ldquo;{report.reporterName}&rdquo; on this remark</span>
                          </label>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`pub-text-${report.id}`}
                          className="block text-[11px] font-semibold text-slate-700"
                        >
                          Published Remark Text (shown to all students on this question)
                        </label>
                        <textarea
                          id={`pub-text-${report.id}`}
                          rows={3}
                          maxLength={QUESTION_REVIEW_LIMITS.remarkTextMax}
                          value={remarkText}
                          onChange={(e) => {
                            setRemarkText(e.target.value);
                            if (
                              sourceMode === 'user_verified' &&
                              e.target.value.trim() !== report.concernText.trim()
                            ) {
                              setSourceMode('admin_modified');
                            }
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`res-note-${report.id}`}
                          className="block text-[11px] font-semibold text-slate-700"
                        >
                          Optional note back to {report.reporterName}
                        </label>
                        <input
                          id={`res-note-${report.id}`}
                          type="text"
                          maxLength={QUESTION_REVIEW_LIMITS.adminResolutionNoteMax}
                          value={resolutionNote}
                          onChange={(e) => setResolutionNote(e.target.value)}
                          placeholder="e.g., Great catch! Published verified note on Q5."
                          className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handlePublishClick(report)}
                          className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? 'Publishing...' : 'Accept & Publish Official Remark'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setReviewingReportId(null)}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Dismiss Form */}
                  {isDismissing && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                      <label
                        htmlFor={`dismiss-note-${report.id}`}
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Optional reason for dismissing (shown only to {report.reporterName})
                      </label>
                      <input
                        id={`dismiss-note-${report.id}`}
                        type="text"
                        maxLength={QUESTION_REVIEW_LIMITS.adminResolutionNoteMax}
                        value={dismissReason}
                        onChange={(e) => setDismissReason(e.target.value)}
                        placeholder="e.g., Checked against ICAI Study Material — answer key is accurate."
                        className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDismissSubmit(report)}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          {isBusy ? 'Saving...' : 'Confirm Dismiss'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDismissingReportId(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : (
        /* SUB-TAB 2: ALL PUBLISHED OFFICIAL REMARKS */
        allRemarks.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <ShieldCheck className="w-6 h-6 text-slate-300 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">
              No official remarks published yet.
            </p>
            <p className="text-xs text-slate-500">
              Accept a student report or click &ldquo;Add Official Remark&rdquo; directly inside any
              quiz question to publish an errata or clarification note.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {allRemarks.map((remark) => {
              const subj = SUBJECT_MAP[remark.subjectId];
              const isEditing = editingRemarkKey === remark.questionKey;
              const isBusy = busyId === remark.questionKey;

              return (
                <article key={remark.questionKey} className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-mono text-slate-500">
                    <span>
                      <strong className="text-slate-900">
                        {subj?.shortName || remark.subjectId.toUpperCase()} · {remark.questionNo}
                      </strong>{' '}
                      · {formatIsoDateReadable(remark.quizDate)} ·{' '}
                      {QUESTION_REMARK_TYPE_LABELS[remark.remarkType]} ·{' '}
                      <span
                        className={
                          remark.isActive
                            ? 'text-emerald-700 font-semibold'
                            : 'text-slate-400 font-semibold'
                        }
                      >
                        {remark.isActive ? 'Visible to Students' : 'Hidden'}
                      </span>
                    </span>
                    {remark.creditedUserName && (
                      <span className="text-[11px]">Credited: {remark.creditedUserName}</span>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 line-clamp-1">
                    Question: &ldquo;{remark.questionSnippet}&rdquo;
                  </p>

                  {isEditing ? (
                    <div className="rounded-xl bg-amber-50/50 border border-amber-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <select
                          value={editRemarkType}
                          onChange={(e) =>
                            setEditRemarkType(e.target.value as QuestionRemarkType)
                          }
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                        >
                          {Object.entries(QUESTION_REMARK_TYPE_LABELS).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editRemarkActive}
                            onChange={(e) => setEditRemarkActive(e.target.checked)}
                            className="rounded border-slate-300 text-[#2563EB]"
                          />
                          <span>Visible to students</span>
                        </label>
                      </div>
                      <textarea
                        rows={3}
                        maxLength={QUESTION_REVIEW_LIMITS.remarkTextMax}
                        value={editRemarkText}
                        onChange={(e) => setEditRemarkText(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveRemarkEdit(remark)}
                          className="px-4 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                        >
                          {isBusy ? 'Saving...' : 'Save Changes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRemarkKey(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed bg-amber-50/50 border border-amber-200/80 rounded-xl p-3">
                      {remark.remarkText}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openRemarkEditor(remark)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      <PenSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isEditing ? 'Cancel Edit' : 'Edit'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleRemarkVisibility(remark)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      {remark.isActive ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Hide (JSON Fixed)</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Show Again</span>
                        </>
                      )}
                    </button>

                    {confirmDeleteId === remark.questionKey ? (
                      <span className="inline-flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteRemarkClick(remark.questionKey)}
                          className="font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          Confirm Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(remark.questionKey)}
                        aria-label={`Delete official remark for ${remark.questionNo}`}
                        className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
