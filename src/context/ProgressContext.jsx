import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  getAssignedReadings,
  getReadingDateKey,
  SPRINT_PLAN,
} from '../data/readingPlan';
import { getProgressStorageKey, getSavedProgress } from '../data/progressStorage';
import { useSettings } from './SettingsContext';

function parseDateKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function getPreviousWeekday(date) {
  const previous = new Date(date);
  previous.setDate(previous.getDate() - 1);

  while (previous.getDay() === 0 || previous.getDay() === 6) {
    previous.setDate(previous.getDate() - 1);
  }

  return previous;
}

function getPreviousDate(date) {
  const previous = new Date(date);
  previous.setDate(previous.getDate() - 1);
  return previous;
}

function calculateStreak(completedDates, readingDate, plan) {
  const dates = new Set(completedDates);
  let cursor = parseDateKey(readingDate);

  if (plan === SPRINT_PLAN) {
    if (!dates.has(getReadingDateKey(cursor))) {
      cursor = getPreviousDate(cursor);
    }

    let sprintStreak = 0;
    while (dates.has(getReadingDateKey(cursor))) {
      sprintStreak += 1;
      cursor = getPreviousDate(cursor);
    }
    return sprintStreak;
  }

  if (cursor.getDay() === 0 || cursor.getDay() === 6) {
    cursor = getPreviousWeekday(cursor);
  }

  if (!dates.has(getReadingDateKey(cursor))) {
    cursor = getPreviousWeekday(cursor);
  }

  let streak = 0;
  while (dates.has(getReadingDateKey(cursor))) {
    streak += 1;
    cursor = getPreviousWeekday(cursor);
  }

  return streak;
}

export function ProgressProvider({ children, userEmail = null }) {
  const savedProgress = getSavedProgress(userEmail);
  const progressStorageKey = getProgressStorageKey(userEmail);
  const { plan, planStartDate } = useSettings();
  const currentDate = new Date();
  const readingDate = getReadingDateKey(currentDate);
  const assignedReadingIds = useMemo(() => (
    getAssignedReadings(currentDate, plan, planStartDate).map((reading) => reading.id)
  ), [plan, planStartDate, readingDate]);
  const [completedReadings, setCompletedReadings] = useState(() => (
    savedProgress.readingDate === readingDate
      ? (Array.isArray(savedProgress.completedReadings)
        ? savedProgress.completedReadings
        : []).filter((id) => assignedReadingIds.includes(id))
      : []
  ));
  const validCompletedReadings = useMemo(() => (
    completedReadings.filter((id) => assignedReadingIds.includes(id))
  ), [assignedReadingIds, completedReadings]);
  const allAssignedReadingsComplete = assignedReadingIds.length > 0 &&
    assignedReadingIds.every((id) => validCompletedReadings.includes(id));
  const [completedDates, setCompletedDates] = useState(
    Array.isArray(savedProgress.completedDates) ? savedProgress.completedDates : []
  );
  const [streak, setStreak] = useState(
    Number.isSafeInteger(savedProgress.streak) ? savedProgress.streak : 0
  );
  const [progressLoaded, setProgressLoaded] = useState(!userEmail);
  const [progressError, setProgressError] = useState('');

  useEffect(() => {
    if (!userEmail) {
      setProgressLoaded(true);
      return;
    }

    setProgressLoaded(false);
    setProgressError('');
    let cancelled = false;

    fetch('/api/progress')
      .then((response) => {
        if (response.status === 401) {
          throw new Error('Your session expired. Log in again to load reading progress.');
        }
        if (!response.ok) {
          throw new Error('Unable to load reading progress');
        }
        return response.json();
      })
      .then((progress) => {
        if (cancelled) return;

        const serverProgress = progress.readingDate === readingDate
          ? (Array.isArray(progress.completedReadings)
            ? progress.completedReadings
            : []).filter((id) => assignedReadingIds.includes(id))
          : [];
        const serverCompletedDates = Array.isArray(progress.completedDates)
          ? progress.completedDates
          : serverProgress.length > 0
            ? [readingDate]
            : [];
        setCompletedReadings(serverProgress);
        setCompletedDates(serverCompletedDates);
        setStreak(calculateStreak(serverCompletedDates, readingDate, plan));
        setProgressLoaded(true);
      })
      .catch((loadError) => {
        if (!cancelled) setProgressError(loadError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [assignedReadingIds, userEmail, readingDate]);

  useEffect(() => {
    setCompletedReadings((currentReadings) => (
      currentReadings.filter((id) => assignedReadingIds.includes(id))
    ));
  }, [assignedReadingIds]);

  useEffect(() => {
    if (!progressLoaded) return;

    const nextCompletedDates = new Set(completedDates);

    if (assignedReadingIds.length > 0) {
      const todayIsComplete = assignedReadingIds.every((id) => (
        validCompletedReadings.includes(id)
      ));
      if (todayIsComplete) {
        nextCompletedDates.add(readingDate);
      } else {
        nextCompletedDates.delete(readingDate);
      }
    }

    const normalizedDates = Array.from(nextCompletedDates);
    const nextStreak = calculateStreak(normalizedDates, readingDate, plan);

    if (normalizedDates.length !== completedDates.length ||
        normalizedDates.some((date) => !completedDates.includes(date))) {
      setCompletedDates(normalizedDates);
    }
    if (nextStreak !== streak) {
      setStreak(nextStreak);
    }
  }, [
    assignedReadingIds,
    completedDates,
    validCompletedReadings,
    progressLoaded,
    plan,
    readingDate,
    streak,
  ]);

  useEffect(() => {
    if (!progressLoaded) return;

    const nextCompletedDates = new Set(completedDates);
    if (assignedReadingIds.length > 0) {
      if (allAssignedReadingsComplete) {
        nextCompletedDates.add(readingDate);
      } else {
        nextCompletedDates.delete(readingDate);
      }
    }
    const normalizedDates = Array.from(nextCompletedDates);
    const nextStreak = calculateStreak(normalizedDates, readingDate, plan);
    const currentProgress = getSavedProgress(userEmail);
    const nextProgress = {
      ...currentProgress,
      completedReadings: validCompletedReadings,
      completedDates: normalizedDates,
      streak: nextStreak,
      readingDate,
      plan,
      planStartDate,
    };

    try {
      localStorage.setItem(progressStorageKey, JSON.stringify(nextProgress));
    } catch (storageError) {
      setProgressError('Unable to save reading progress in this browser');
    }

    if (userEmail) {
      fetch('/api/progress', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(nextProgress),
      })
        .then((response) => {
          if (!response.ok) {
            throw new Error('Unable to save reading progress');
          }
          setProgressError('');
        })
        .catch((saveError) => {
          setProgressError(saveError.message);
        });
    }
  }, [
    allAssignedReadingsComplete,
    assignedReadingIds,
    completedDates,
    validCompletedReadings,
    plan,
    planStartDate,
    progressLoaded,
    readingDate,
    userEmail,
  ]);

  return (
    <ProgressContext.Provider value={{
      completedReadings: validCompletedReadings,
      setCompletedReadings,
      streak,
    }}>
      {progressError && (
        <p className="container alert alert-warning mt-3" role="alert">
          {progressError}. Refresh the page to retry synchronization.
        </p>
      )}
      {children}
    </ProgressContext.Provider>
  );
}

const ProgressContext = createContext(null);

export function useProgress() {
  const progress = useContext(ProgressContext);

  if (!progress) {
    throw new Error('useProgress must be used within a ProgressProvider');
  }

  return progress;
}
