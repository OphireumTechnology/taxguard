/**
 * Screens load in parts. When one file of a part does not arrive (connection dropped for a moment, or a newer version
 * replaced it), nothing is broken: the browser only remembers the failed file until the page is loaded again.
 */
const KEY = 'tg_page_part_reload_at';
const AGAIN_AFTER_MS = 60_000;

/** The wording of Chromium, Firefox and Safari, and of Vite for a stylesheet. */
export function isPagePartFailure(message: string | undefined): boolean {
  return /dynamically imported module|importing a module script failed|unable to preload css|loading (css )?chunk|chunkloaderror/i.test(message ?? '');
}

/** True at most once a minute, and never while the device is offline: a reload then would lose the page altogether. */
export function claimPagePartReload(storage: Pick<Storage, 'getItem' | 'setItem'>, online: boolean, now = Date.now()): boolean {
  if (!online) return false;
  try {
    const last = Number(storage.getItem(KEY));
    if (last && now - last < AGAIN_AFTER_MS) return false;
    storage.setItem(KEY, String(now));
    return storage.getItem(KEY) === String(now);
  } catch { return false; } // Without a memory of the last reload it could reload for ever.
}
