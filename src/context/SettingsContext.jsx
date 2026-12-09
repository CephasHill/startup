import React, { createContext, useContext, useState } from 'react';
import { BIBLE_VERSIONS, getSavedBibleVersion, saveBibleVersion } from '../data/bible';
import {
  getDateInputValue,
  isValidDateInput,
  PLAN_OPTIONS,
  WEEKDAY_PLAN,
} from '../data/readingPlan';
import { readStoredJson } from '../data/storage';

const progressStorageKey = 'nt-connect-progress';

const SettingsContext = createContext(null);

function getSavedProgress() {
  const savedProgress = readStoredJson(progressStorageKey, {});
  return savedProgress && typeof savedProgress === 'object' && !Array.isArray(savedProgress)
    ? savedProgress
    : {};
}

function getSavedPlan() {
  const savedPlan = getSavedProgress().plan;
  return PLAN_OPTIONS.some((option) => option.value === savedPlan)
    ? savedPlan
    : WEEKDAY_PLAN;
}

function getSavedPlanStartDate() {
  const savedStartDate = getSavedProgress().planStartDate;
  return isValidDateInput(savedStartDate)
    ? savedStartDate
    : getDateInputValue();
}

export function SettingsProvider({ children }) {
  const [bibleVersion, setBibleVersionState] = useState(getSavedBibleVersion);
  const [plan, setPlan] = useState(getSavedPlan);
  const [planStartDate, setPlanStartDate] = useState(getSavedPlanStartDate);

  const changePlan = (nextPlan) => {
    setPlan(nextPlan);
    const savedProgress = getSavedProgress();
    localStorage.setItem(progressStorageKey, JSON.stringify({ ...savedProgress, plan: nextPlan }));
  };

  const changePlanStartDate = (nextStartDate) => {
    if (!isValidDateInput(nextStartDate)) return;
    setPlanStartDate(nextStartDate);
    const savedProgress = getSavedProgress();
    localStorage.setItem(
      progressStorageKey,
      JSON.stringify({ ...savedProgress, planStartDate: nextStartDate })
    );
  };

  const setBibleVersion = (version) => {
    if (BIBLE_VERSIONS.some((availableVersion) => availableVersion.value === version)) {
      setBibleVersionState(version);
      saveBibleVersion(version);
    }
  };

  return (
    <SettingsContext.Provider value={{
      bibleVersion,
      setBibleVersion,
      plan,
      setPlan: changePlan,
      planStartDate,
      setPlanStartDate: changePlanStartDate,
    }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const settings = useContext(SettingsContext);

  if (!settings) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }

  return settings;
}
