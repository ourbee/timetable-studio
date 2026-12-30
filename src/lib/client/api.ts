/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Browser-side storage for the app's data.
//
// Every college that uses Timetable Studio works entirely in its OWN browser:
// there is no login and no shared server database, so nobody can see or
// overwrite anyone else's timetable. Each stored document lives in
// localStorage under "tts:<key>" as { v: value, t: savedAt }. The whole app
// reads and writes through loadData / saveData, so this file is the only place
// that knows where the data physically lives.
//
// Because it is per-browser, the Data page offers Backup (download
// everything as one JSON file) and Restore (load such a file back) so data can
// be kept safe or moved between computers.

const PREFIX = "tts:";

type Wrapped = { v: unknown; t: string };

function canUseStorage(): boolean {
  return typeof window !== "undefined" && !!window.localStorage;
}

export async function loadData<T>(key: string): Promise<T | null> {
  if (!canUseStorage()) return null;
  const raw = window.localStorage.getItem(PREFIX + key);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Wrapped;
    return (parsed?.v ?? null) as T | null;
  } catch {
    return null;
  }
}

/** When a key was last saved, or null if never. */
export async function loadUpdatedAt(key: string): Promise<string | null> {
  if (!canUseStorage()) return null;
  const raw = window.localStorage.getItem(PREFIX + key);
  if (raw === null) return null;
  try {
    return (JSON.parse(raw) as Wrapped).t ?? null;
  } catch {
    return null;
  }
}

export async function saveData(
  key: string,
  value: unknown
): Promise<{ ok: boolean; error?: string }> {
  if (!canUseStorage()) {
    return { ok: false, error: "Storage is not available in this browser." };
  }
  try {
    const wrapped: Wrapped = { v: value, t: new Date().toISOString() };
    window.localStorage.setItem(PREFIX + key, JSON.stringify(wrapped));
    return { ok: true };
  } catch (e) {
    // The usual cause is the ~5 MB per-site localStorage quota.
    return {
      ok: false,
      error:
        e instanceof Error && /quota/i.test(e.message)
          ? "This browser's storage is full. Download a backup, then remove old saved versions."
          : "Could not save to this browser's storage.",
    };
  }
}

/** Every stored document, keyed by name — used for the JSON backup download. */
export async function loadAllData(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (!canUseStorage()) return out;
  for (let i = 0; i < window.localStorage.length; i++) {
    const full = window.localStorage.key(i);
    if (!full || !full.startsWith(PREFIX)) continue;
    const key = full.slice(PREFIX.length);
    out[key] = await loadData(key);
  }
  return out;
}

/**
 * Restore a backup: writes every key/value back into this browser. Whatever the
 * backup does not have goes, so an old timetable never stays behind on new data.
 */
export async function saveAllData(
  data: Record<string, unknown>
): Promise<{ ok: boolean; error?: string; count: number }> {
  let count = 0;
  for (const [key, value] of Object.entries(data)) {
    const r = await saveData(key, value);
    if (!r.ok) return { ok: false, error: r.error, count };
    count++;
  }
  Object.keys(await loadAllData()).forEach((key) => {
    if (!(key in data)) window.localStorage.removeItem(PREFIX + key);
  });
  return { ok: true, count };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
