const STORAGE_KEY = 'repocity-welcomed';

/** True once someone in this browser has been told what the site is. */
export function wasWelcomed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function rememberWelcome(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Storage can be blocked. The welcome then comes back next time.
  }
}
