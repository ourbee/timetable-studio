/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Times as people write them: "Mon 1-3, Wed 5, Fri" in the tables, and clock
// times ("9:30–10:15") worked out from when the college day starts.

import { DAY_NAMES, TimeGrid } from "./types";

/** One period of the week, or a whole day when period is null. */
export type WeekTime = { day: string; period: number | null };

export type ParsedTimes = {
  times: WeekTime[];
  bad: string[]; // the bits that could not be understood
};

/**
 * Reads "Mon 1-3, Wed 5, Fri". A day on its own means the whole day, and a
 * number on its own belongs to the day before it ("Mon 1, 3").
 */
export function parseTimes(text: string | undefined): ParsedTimes {
  const out: ParsedTimes = { times: [], bad: [] };
  let day = "";
  (text ?? "").split(/[,;\n]/).forEach((raw) => {
    const bit = raw.trim();
    if (!bit) return;
    const m = /^([a-z]*)\.?\s*(?:(?:p|period)?\s*(\d+)(?:\s*(?:-|–|—|to)\s*p?\s*(\d+))?)?$/i.exec(bit);
    const word = (m?.[1] ?? "").toLowerCase().replace(/^p(eriod)?$/, "");
    if (word) day = DAY_NAMES.find((d) => word.length >= 3 && d.toLowerCase().startsWith(word.slice(0, 3))) ?? "";
    const from = m?.[2] ? Number(m[2]) : null;
    const to = m?.[3] ? Number(m[3]) : from;
    if (!m || !day || (from === null && !word) || (from !== null && (from < 1 || to! < from || to! > 20))) {
      out.bad.push(bit);
      return;
    }
    if (from === null) out.times.push({ day, period: null });
    else for (let p = from; p <= to!; p++) out.times.push({ day, period: p });
  });
  return out;
}

/** Is this period inside one of the times? */
export const covers = (times: WeekTime[], day: string, period: number): boolean =>
  times.some((t) => t.day === day && (t.period === null || t.period === period));

/* ---------- clock times ---------- */

const clock = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, "0")}`;
};

/** Minutes from midnight at which a period starts, or null when no start is set. */
function startOf(grid: TimeGrid, period: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(grid.dayStart ?? "");
  if (!m) return null;
  const pauses = (grid.shortBreaks ?? [])
    .filter((b) => b.after < period)
    .reduce((s, b) => s + b.minutes, 0);
  return Number(m[1]) * 60 + Number(m[2]) + (period - 1) * grid.periodMinutes + pauses;
}

/** "9:30–10:15", or "" when the college has not said when its day starts. */
export function periodTime(grid: TimeGrid, period: number): string {
  const from = startOf(grid, period);
  return from === null ? "" : `${clock(from)}–${clock(from + grid.periodMinutes)}`;
}

/** The short break straight after a period, ready to print; null when there is none. */
export function shortBreakAfter(grid: TimeGrid, period: number): string | null {
  const minutes = (grid.shortBreaks ?? [])
    .filter((b) => b.after === period)
    .reduce((s, b) => s + b.minutes, 0);
  if (minutes === 0) return null;
  const from = startOf(grid, period);
  if (from === null) return `${minutes} min`;
  return `${clock(from + grid.periodMinutes)}–${clock(from + grid.periodMinutes + minutes)}`;
}
