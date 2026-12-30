/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Single source of truth for the workbook layout: sheet names, column
// headers, and per-sheet help text. Template generation and upload parsing
// both read from here, so they can never drift apart.

export const SHEETS = {
  combinations: {
    name: "Combinations",
    headers: ["Semester", "Major", "Component", "Compulsory", "Options"],
    help: [
      "One row per semester + major + component (Major, Minor 1, Minor 2, IDC, AEC I, CVAC, ...).",
      "Major = ALL means the row applies to every major of that semester (typical for AEC/CVAC).",
      "A major with its own row for the same component uses that row INSTEAD of the ALL row.",
      "Options: one subject if fixed, or several separated by commas if the student chooses one.",
      "Compulsory: Yes or No (leave blank for Yes).",
    ],
  },
  papers: {
    name: "Papers",
    headers: [
      "Subject or Paper Name", "Course Type", "Department offered by", "Semester",
      "Sessions per week", "Periods per session", "Room type", "Paper title (optional)",
    ],
    // Older workbooks used these headers — they still import fine.
    aliases: {
      "Subject": "Subject or Paper Name",
      "Component": "Course Type",
      "Department": "Department offered by",
      "Paper": "Paper title (optional)",
    } as Record<string, string>,
    optional: ["Periods per session", "Room type", "Paper title (optional)"],
    help: [
      "One row per paper/course taught. Example: Hindi | AEC | Hindi | 2 | 2.",
      "Subject or Paper Name: must match the option text used on the Combinations sheet (e.g. 'Alternative English').",
      "Course Type: the BASE word — Major, Minor, IDC, AEC, CVAC (no numbers; a 'Minor' paper serves both Minor 1 and Minor 2).",
      "Department offered by: the department that teaches it (e.g. Alternative English → English).",
      "Sessions per week: how many separate classes of it the week must contain.",
      "Periods per session (optional): 1 normally, 2 for a double period / practical.",
      "Room type (optional): leave blank for any lecture room; use Lab/Seminar to require that room type.",
      "Paper title (optional): a custom display name for the timetable. Left blank, it becomes e.g. 'Hindi — AEC (Sem 2)'.",
      "Several papers of the same subject, type and semester (e.g. four Semester 5 Major papers)? One row each, every one with its own Paper title.",
    ],
  },
  teachers: {
    name: "Teachers",
    headers: [
      "Initials", "Name", "Department", "Rank",
      "Min classes (CAS)", "Max classes", "Off-day",
    ],
    help: [
      "Initials must be unique — they identify the teacher throughout the app.",
      "Min classes (CAS): the weekly classes this teacher MUST get for CAS. Max: their weekly cap.",
      "Off-day: the weekly preparation day (e.g. Wednesday). Leave blank if none.",
    ],
  },
  enrolment: {
    name: "Enrolment",
    headers: ["Semester", "Major", "Component", "Option", "Students"],
    help: [
      "TOTAL row: leave Component and Option blank — Students is the major's full strength.",
      "Option row: e.g. Component = Minor 1, Option = Sociology, Students = 35.",
      "Option rows are optional. Missing splits are estimated evenly (and clearly marked as estimates).",
    ],
  },
  rooms: {
    name: "Rooms",
    headers: ["Room", "Capacity", "Type"],
    help: [
      "Type: Lecture (default), Lab, Seminar — or your own labels. Must match 'Room type' used in Papers.",
    ],
  },
} as const;

export type SheetId = keyof typeof SHEETS;

/** Loose header matching: 'Sessions per week', 'sessions_per_week' etc. all match. */
export function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Legacy-header → current-header map for a sheet (empty for most sheets). */
export function sheetAliases(id: SheetId): Record<string, string> {
  return (SHEETS[id] as { aliases?: Record<string, string> }).aliases ?? {};
}

/** Headers that may be missing from an uploaded sheet without complaint. */
export function sheetOptional(id: SheetId): readonly string[] {
  return (SHEETS[id] as { optional?: readonly string[] }).optional ?? [];
}
