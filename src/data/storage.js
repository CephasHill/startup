export function readStoredJson(key, fallback) {
  try {
    const storedValue = localStorage.getItem(key);
    return storedValue === null ? fallback : JSON.parse(storedValue);
  } catch (error) {
    console.warn(`Unable to read local storage key "${key}".`, error);
    try {
      localStorage.removeItem(key);
    } catch (removeError) {
      console.error(`Unable to clear local storage key "${key}".`, removeError);
    }
    return fallback;
  }
}
