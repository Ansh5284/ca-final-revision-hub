import type { McqQuiz, QuizAttemptRecord } from '../types/archive';

export interface CalendarDayCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  quizzes: McqQuiz[];
  attempts: QuizAttemptRecord[];
  latestCompletedAttempt: QuizAttemptRecord | null;
  latestDraftAttempt: QuizAttemptRecord | null;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatMonthYear(year: number, monthIndex: number): string {
  return `${MONTH_NAMES[monthIndex] || ''} ${year}`;
}

export function formatIsoDateReadable(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) {
    return isoDate;
  }
  return `${day} ${SHORT_MONTHS[monthIdx]} ${year}`;
}

export function toIsoDateString(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Picks the calendar month of the newest available quiz (or today if none).
 */
export function getInitialCalendarMonth(
  quizzes: McqQuiz[],
  fallbackTodayIso?: string,
): { year: number; monthIndex: number } {
  const dates = quizzes
    .map((q) => q.publishedDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const anchor = dates[dates.length - 1] || fallbackTodayIso || new Date().toISOString().slice(0, 10);
  const [y, m] = anchor.split('-').map(Number);
  return { year: y || 2026, monthIndex: Math.max(0, Math.min(11, (m || 1) - 1)) };
}

/**
 * Shifts a (year, monthIndex) pair by deltaMonths (-1 for prev, +1 for next).
 */
export function shiftCalendarMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number,
): { year: number; monthIndex: number } {
  const d = new Date(Date.UTC(year, monthIndex + deltaMonths, 1));
  return { year: d.getUTCFullYear(), monthIndex: d.getUTCMonth() };
}

/**
 * Builds a clean Sunday-to-Saturday month grid (35 or 42 cells) annotated with
 * published quizzes and the signed-in student's saved attempts for each date.
 */
export function buildCalendarMonthGrid(
  year: number,
  monthIndex: number,
  quizzes: McqQuiz[],
  attempts: QuizAttemptRecord[],
  todayIso?: string,
): CalendarDayCell[] {
  const today = todayIso || new Date().toISOString().slice(0, 10);

  const quizzesByDate = new Map<string, McqQuiz[]>();
  for (const q of quizzes) {
    const list = quizzesByDate.get(q.publishedDate) || [];
    list.push(q);
    quizzesByDate.set(q.publishedDate, list);
  }

  const attemptsByDate = new Map<string, QuizAttemptRecord[]>();
  for (const a of attempts) {
    const list = attemptsByDate.get(a.quizDate) || [];
    list.push(a);
    attemptsByDate.set(a.quizDate, list);
  }

  const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDayUtc.getUTCDay(); // 0 = Sun ... 6 = Sat
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const totalCells = startWeekday + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayOffset = i - startWeekday + 1;
    const cellDate = new Date(Date.UTC(year, monthIndex, dayOffset));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth();
    const cellDay = cellDate.getUTCDate();
    const isoDate = toIsoDateString(cellYear, cellMonth, cellDay);

    const dayQuizzes = quizzesByDate.get(isoDate) || [];
    const dayAttempts = [...(attemptsByDate.get(isoDate) || [])].sort(
      (a, b) => b.updatedAtMs - a.updatedAtMs,
    );
    const latestCompletedAttempt =
      dayAttempts.find((a) => a.status === 'completed' && a.mode === 'date') ||
      dayAttempts.find((a) => a.status === 'completed') ||
      null;
    const latestDraftAttempt =
      dayAttempts.find((a) => a.status === 'in_progress' && a.mode === 'date') || null;

    cells.push({
      isoDate,
      dayOfMonth: cellDay,
      inCurrentMonth: cellMonth === monthIndex,
      isToday: isoDate === today,
      quizzes: dayQuizzes,
      attempts: dayAttempts,
      latestCompletedAttempt,
      latestDraftAttempt,
    });
  }

  return cells;
}
