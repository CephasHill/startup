import { readStoredJson } from './storage';

const progressStoragePrefix = 'nt-connect-progress';

export function getProgressStorageKey(userEmail) {
  return userEmail
    ? `${progressStoragePrefix}:${encodeURIComponent(userEmail.toLowerCase())}`
    : `${progressStoragePrefix}:anonymous`;
}

export function getSavedProgress(userEmail) {
  const savedProgress = readStoredJson(getProgressStorageKey(userEmail), {});
  return savedProgress && typeof savedProgress === 'object' && !Array.isArray(savedProgress)
    ? savedProgress
    : {};
}
