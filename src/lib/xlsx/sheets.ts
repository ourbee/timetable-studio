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
      "Options: one subject if fixed, or several separated by commas if the student chooses one.",
      "Compulsory: Yes or No (leave blank for Yes).",
    ],
  },
  papers: {
    name: "Papers",
    headers: [
      "Paper", "Department", "Subject", "Semester", "Component",
      "Sessions per week", "Periods per session", "Room type",
    ],
    help: [
      "One row per actual paper taught. Paper names must be unique.",
      "Subject: leave blank if it is the same as the Department.",
      "Component: the BASE word — Major, Minor, IDC, AEC, CVAC (no numbers; a 'Minor' paper serves both Minor 1 and Minor 2).",
      "Periods per session: 1 normally, 2 for a double period / practical.",
      "Room type: leave blank for any lecture room; use Lab/Seminar to require that room type.",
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
