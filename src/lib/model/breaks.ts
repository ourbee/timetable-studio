/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// When is the lunch break? The college sets one break per day. A semester may
// have its own instead, and then the college's break is an ordinary teaching
// period for it. Every page and the solver ask here, so they always agree.

import { TimeGrid, TimeGridDay } from "./types";

/**
 * Break periods of one semester on one day. With semester = null: the periods
 * when the whole college is on its break, so nothing at all is taught.
 */
export function breaksOn(grid: TimeGrid, day: TimeGridDay, semester: number | null): number[] {
  const inDay = (p: number) => p >= 1 && p <= day.periods;
  const college = day.breakPeriods.filter(inDay);
  const own = grid.semesterBreaks ?? {};
  if (semester === null) return college.filter((p) => Object.values(own).every((o) => o === p));
  const period = own[semester];
  return period === undefined ? college : [period].filter(inDay);
}

/** The grid as one semester sees it (or, with null, the whole college). */
export function gridFor(grid: TimeGrid, semester: number | null): TimeGrid {
  return {
    ...grid,
    days: grid.days.map((d) => ({ ...d, breakPeriods: breaksOn(grid, d, semester) })),
  };
}

/** Working days with the periods that can hold a class. */
export function teachingDays(
  grid: TimeGrid,
  semester: number | null
): { day: string; periods: number[] }[] {
  return grid.days
    .filter((d) => d.enabled)
    .map((d) => {
      const breaks = breaksOn(grid, d, semester);
      return {
        day: d.name,
        periods: Array.from({ length: d.periods }, (_, i) => i + 1).filter((p) => !breaks.includes(p)),
      };
    });
}

/** Where a break goes when the user first asks for one: the middle of the day. */
export function suggestedBreak(grid: TimeGrid, day: TimeGridDay): number[] {
  const longest = Math.max(...grid.days.filter((d) => d.enabled).map((d) => d.periods), 1);
  const middle = Math.ceil(longest / 2);
  return middle > 1 && middle < day.periods ? [middle] : []; // short days finish before lunch
}
