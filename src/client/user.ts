// One browser, two people: what one of them left here isn't for the next.

const USER = "triage-user";
/** What this browser keeps about your items (marks.ts). How the app is set up, such as the widths, may stay. */
const YOURS = ["triage-marks"];

/** Who this tab was opened as. */
let loadedAs: string | undefined;

/**
 * False if the answer is for someone else than this tab, or than this browser was last used by. What was kept is then
 * removed and the page loads again, so nothing of the one before is shown, or mixed with what's new.
 */
export function sameUser(user: string | null): boolean {
  if (!user || user === loadedAs) return true;
  try {
    const last = localStorage.getItem(USER);
    if (last !== user) {
      if (last) for (const key of YOURS) localStorage.removeItem(key);
      localStorage.setItem(USER, user);
    }
    if (!loadedAs && (!last || last === user)) {
      loadedAs = user;
      return true;
    }
  } catch {
    // No storage, so nothing was kept either.
    if (!loadedAs) {
      loadedAs = user;
      return true;
    }
  }
  window.location.reload();
  return false;
}
