/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Everything the scheduling pages need, loaded together, plus a fingerprint
// of it. A draft remembers the fingerprint it was made from, so the app can
// tell when the data has moved on since.

import {
  DATASET_KEYS,
  Datasets,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
} from "@/lib/model/types";
import { loadData } from "./api";

export type Workspace = {
  data: Datasets;
  grid: TimeGrid;
  general: GeneralSettings;
  stamp: string;
};

export async function loadWorkspace(): Promise<Workspace> {
  const grid = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
  const general = (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
  const data = {} as Record<string, unknown[]>;
  for (const key of DATASET_KEYS) data[key] = (await loadData<unknown[]>(`dataset:${key}`)) ?? [];
  return {
    data: data as unknown as Datasets,
    grid,
    general,
    // these do not change where classes can go, so they do not make a timetable
    // out of date
    stamp: fingerprint(
      JSON.stringify([
        { ...grid, dayStart: undefined, shortBreaks: undefined },
        { ...general, collegeName: undefined, startDate: undefined },
        { ...data, offerings: undefined },
      ], skipBlank)
    ),
  };
}

// The columns added in version 1.2, left blank, mean the same as not being there
// at all (data from before then), so blanks do not count as a change.
const ADDED = new Set([
  "maxGroup", "sameTime", "fixedTimes",
  "multiDept", "otherDepartments", "papers", "unavailable", "maxPerDay", "maxInRow",
  "homeDepartments", "homeOnly",
]);
const skipBlank = (key: string, value: unknown) =>
  ADDED.has(key) && (!value || (Array.isArray(value) && value.length === 0)) ? undefined : value;

// FNV-1a: enough to notice a change, not meant to be secure
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}-${text.length}`;
}
