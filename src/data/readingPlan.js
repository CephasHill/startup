import { NEW_TESTAMENT_BOOKS } from './bible';

export const WEEKDAY_PLAN = '5x5 Weekday Plan';
export const SPRINT_PLAN = '90-Day Sprint';
const DAYS_IN_SPRINT = 90;
const DAYS_PER_SPRINT_CYCLE = 9;
const CHAPTERS_PER_SPRINT_CYCLE = (DAYS_PER_SPRINT_CYCLE - 1) * 3 + 2;
const TOTAL_CHAPTERS = NEW_TESTAMENT_BOOKS.reduce(
  (total, book) => total + book.chapters,
  0
);
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

function countWeekdaysSinceJanuaryFirst(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  const current = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  let weekdays = 0;

  for (const day = new Date(start); day <= current; day.setDate(day.getDate() + 1)) {
    if (day.getDay() !== 0 && day.getDay() !== 6) {
      weekdays += 1;
    }
  }

  return weekdays;
}

function getReadingIndex(date) {
  const weekdaysSinceJanuaryFirst = countWeekdaysSinceJanuaryFirst(date);
  const chapterIndex = Math.max(weekdaysSinceJanuaryFirst, 1) - 1;

  return Math.min(chapterIndex, TOTAL_CHAPTERS - 1);
}

function getChapterAtIndex(index) {
  let chaptersBeforeBook = 0;

  for (const book of NEW_TESTAMENT_BOOKS) {
    if (index < chaptersBeforeBook + book.chapters) {
      const chapter = index - chaptersBeforeBook + 1;

      return {
        id: `${book.slug}-${chapter}`,
        book: book.slug,
        chapter,
        label: `${book.name} ${chapter}`,
        detail: `Read ${book.name} chapter ${chapter}`,
      };
    }

    chaptersBeforeBook += book.chapters;
  }

  return null;
}

export function getDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateInput(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getSprintDayIndex(date, startDate) {
  if (!isValidDateInput(startDate) || !Number.isFinite(date.getTime())) {
    return null;
  }
  const [year, month, day] = startDate.split('-').map(Number);
  const startDay = Math.floor(Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY);
  const currentDay = Math.floor(Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ) / MILLISECONDS_PER_DAY);
  return currentDay - startDay;
}

export function getSprintDayNumber(date, startDate) {
  const dayIndex = getSprintDayIndex(date, startDate);
  return dayIndex === null ? null : dayIndex + 1;
}

export function getAssignedReadings(
  date = new Date(),
  plan = WEEKDAY_PLAN,
  planStartDate = getDateInputValue(date)
) {
  if (plan === SPRINT_PLAN) {
    const dayIndex = getSprintDayIndex(date, planStartDate);
    if (dayIndex === null || dayIndex < 0 || dayIndex >= DAYS_IN_SPRINT) {
      return [];
    }

    const dayWithinCycle = dayIndex % DAYS_PER_SPRINT_CYCLE;
    const chaptersBeforeToday = Math.floor(dayIndex / DAYS_PER_SPRINT_CYCLE) *
      CHAPTERS_PER_SPRINT_CYCLE + dayWithinCycle * 3;
    const chaptersToday = dayWithinCycle === DAYS_PER_SPRINT_CYCLE - 1 ? 2 : 3;

    return Array.from({ length: chaptersToday }, (_unused, index) => (
      getChapterAtIndex(chaptersBeforeToday + index)
    )).filter(Boolean);
  }

  return [getChapterAtIndex(getReadingIndex(date))].filter(Boolean);
}

export function getReadingDateKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export const PLAN_OPTIONS = [
  { value: WEEKDAY_PLAN, label: WEEKDAY_PLAN },
  { value: SPRINT_PLAN, label: SPRINT_PLAN },
];
