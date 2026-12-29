import { CheckCircle2, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { DescriptiveTestPaper } from '../types/archive';
import {
  buildDescriptiveCalendarMonthGrid,
  countQuestionsByStatus,
  type QuestionVaultStatusInfo,
} from '../utils/descriptiveDashboard';
import {
  formatIsoDateReadable,
  formatMonthYear,
  shiftCalendarMonth,
} from '../utils/quizCalendar';

interface DescriptiveCalendarWidgetProps {
  year: number;
  monthIndex: number;
  selectedDate: string;
  tests: DescriptiveTestPaper[];
  statusMap: Record<string, QuestionVaultStatusInfo>;
  onChangeMonth: (next: { year: number; monthIndex: number }) => void;
  onSelectDate: (isoDate: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function DescriptiveCalendarWidget({
  year,
  monthIndex,
  selectedDate,
  tests,
  statusMap,
  onChangeMonth,
  onSelectDate,
}: DescriptiveCalendarWidgetProps) {
  const cells = buildDescriptiveCalendarMonthGrid(year, monthIndex, tests, statusMap);

  const uniqueDates = Array.from(new Set(tests.map((t) => t.publishedDate)))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => b.localeCompare(a));

  const handleJumpToDate = (isoDate: string) => {
    const [y, m] = isoDate.split('-').map(Number);
    if (y && m) {
      onChangeMonth({ year: y, monthIndex: m - 1 });
    }
    onSelectDate(isoDate);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Month Navigation Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">
          {formatMonthYear(year, monthIndex)}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeMonth(shiftCalendarMonth(year, monthIndex, -1))}
            aria-label="Previous month"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftCalendarMonth(year, monthIndex, 1))}
            aria-label="Next month"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="text-[11px] font-semibold text-slate-400 py-1 select-none"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Descriptive test calendar">
        {cells.map((cell) => {
          const isSelected = cell.isoDate === selectedDate;
          const hasTest = cell.tests.length > 0;
          const savedTotal = cell.evaluatedCount + cell.pendingCount;
          const allEvaluated = hasTest && cell.totalQuestions > 0 && cell.evaluatedCount === cell.totalQuestions;
          const hasSavedProgress = hasTest && savedTotal > 0 && !allEvaluated;

          let cellClasses =
            'bg-white border-transparent text-slate-400 hover:bg-slate-50 hover:text-slate-700';

          if (isSelected) {
            cellClasses = 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs';
          } else if (allEvaluated) {
            cellClasses =
              'bg-emerald-50/70 border-emerald-200 text-emerald-950 hover:border-emerald-400';
          } else if (hasSavedProgress) {
            cellClasses =
              'bg-amber-50/70 border-amber-200 text-amber-950 hover:border-amber-400';
          } else if (hasTest) {
            cellClasses =
              'bg-[#EFF6FF] border-blue-200 text-[#1D4ED8] hover:border-[#2563EB]';
          } else if (cell.inCurrentMonth) {
            cellClasses =
              'bg-white border-transparent text-slate-700 hover:bg-slate-50 hover:border-slate-200';
          }

          const statusSummary = allEvaluated
            ? `All ${cell.totalQuestions} evaluated`
            : hasSavedProgress
              ? `${savedTotal} of ${cell.totalQuestions} saved (${cell.pendingCount} pending AI)`
              : hasTest
                ? `${cell.totalQuestions} questions published`
                : 'No test';

          return (
            <button
              key={cell.isoDate}
              type="button"
              onClick={() => onSelectDate(cell.isoDate)}
              aria-label={`${formatIsoDateReadable(cell.isoDate)} — ${statusSummary}`}
              aria-pressed={isSelected}
              className={`min-h-[46px] sm:min-h-[52px] rounded-xl border p-1 flex flex-col items-center justify-between transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB] ${cellClasses} ${
                !cell.inCurrentMonth && !isSelected ? 'opacity-45' : ''
              }`}
            >
              <span className="text-xs font-semibold font-mono tabular-nums leading-none mt-0.5">
                {cell.dayOfMonth}
              </span>

              <span className="text-[10px] font-mono tabular-nums leading-none flex items-center gap-0.5 mb-0.5">
                {allEvaluated ? (
                  <>
                    <CheckCircle2 className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    <span>
                      {cell.evaluatedCount}/{cell.totalQuestions}
                    </span>
                  </>
                ) : hasSavedProgress ? (
                  <>
                    <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    <span>
                      {savedTotal}/{cell.totalQuestions}
                    </span>
                  </>
                ) : hasTest ? (
                  <span className="font-semibold">{cell.totalQuestions}Q</span>
                ) : (
                  <span className="sr-only">Empty</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#EFF6FF] border border-blue-300" />
          Test published
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-3 h-3 text-emerald-600" aria-hidden="true" />
          All evaluated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3 h-3 text-amber-600" aria-hidden="true" />
          Saved / Pending AI
        </span>
      </div>

      {/* Quick Jump to Available Test Dates */}
      {uniqueDates.length > 0 && (
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <p className="text-xs font-semibold text-slate-700">Available test dates</p>
          <div className="flex flex-wrap gap-1.5">
            {uniqueDates.slice(0, 12).map((d) => {
              const active = d === selectedDate;
              const dateQs = tests.filter((t) => t.publishedDate === d).flatMap((t) => t.questions);
              const counts = countQuestionsByStatus(dateQs, statusMap);
              const savedTotal = counts.evaluated + counts.saved_pending;
              const badgeSuffix =
                counts.total > 0 && counts.evaluated === counts.total
                  ? ` · ${counts.evaluated}/${counts.total} graded`
                  : savedTotal > 0
                    ? ` · ${savedTotal}/${counts.total} saved`
                    : '';

              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleJumpToDate(d)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium font-mono tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {formatIsoDateReadable(d)}
                  {badgeSuffix}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
