/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useSyncExternalStore } from "react";
import type { Orientation } from "@/components/TimetableGrid";

// Days down or days across: one choice for every page, kept in this browser.
// It is a way of looking, not part of the timetable, so its key stays outside
// "tts:" and it does not go into backups.
const KEY = "tts-ui:orientation";
const listeners = new Set<() => void>();
// what was chosen last on this visit, in case the browser refuses to keep it
let chosen: Orientation | null = null;

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

function read(): Orientation {
  if (chosen) return chosen;
  try {
    return window.localStorage.getItem(KEY) === "days-across" ? "days-across" : "days-down";
  } catch {
    return "days-down";
  }
}

function choose(o: Orientation) {
  chosen = o;
  try {
    window.localStorage.setItem(KEY, o);
  } catch {
    // not kept for next time; still used until the page is reloaded
  }
  listeners.forEach((l) => l());
}

export function useOrientation(): [Orientation, (o: Orientation) => void] {
  return [useSyncExternalStore(subscribe, read, () => "days-down" as const), choose];
}
