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
      "Subjects taken as a pair (e.g. the two Core Courses of a 3-year multidisciplinary student): join them with a plus, like 'English + History, English + Sociology'.",
      "Compulsory: Yes or No (leave blank for Yes).",
    ],
  },
  papers: {
    name: "Papers",
    headers: [
      "Subject or Paper Name", "Course Type", "Department offered by", "Semester",
      "Sessions per week", "Periods per session", "Room type", "Paper title (optional)",
      "Largest group size", "Same-time group", "Fixed times",
    ],
    // Older workbooks used these headers — they still import fine.
    aliases: {
      "Subject": "Subject or Paper Name",
      "Component": "Course Type",
      "Department": "Department offered by",
      "Paper": "Paper title (optional)",
    } as Record<string, string>,
    optional: [
      "Periods per session", "Room type", "Paper title (optional)",
      "Largest group size", "Same-time group", "Fixed times",
    ],
    help: [
      "One row per paper/course taught. Example: Hindi | AEC | Hindi | 2 | 2.",
      "Subject or Paper Name: must match the option text used on the Combinations sheet (e.g. 'Alternative English').",
      "Course Type: the BASE word — Major, Minor, IDC, AEC, CVAC (no numbers; a 'Minor' paper serves both Minor 1 and Minor 2).",
      "A class shared by two groups: join the course types with a plus, e.g. 'Major + CC' or 'Minor + CC'.",
      "Department offered by: the department that teaches it (e.g. Alternative English → English).",
      "Sessions per week: how many separate classes of it the week must contain.",
      "Periods per session (optional): 1 normally, 2 for a double period / practical.",
      "Room type (optional): leave blank for any lecture room; use Lab/Seminar to require that room type.",
      "Paper title (optional): a custom display name for the timetable. Left blank, it becomes e.g. 'Hindi — AEC (Sem 2)'.",
      "Several papers of the same subject, type and semester (e.g. four Semester 5 Major papers)? One row each, every one with its own Paper title.",
      "Largest group size (optional): the most students in one class, e.g. 20 for a lab batch. Bigger groups are split.",
      "Same-time group (optional): give papers the same label (e.g. AEC) and they always meet at the same time.",
      "Fixed times (optional): when its classes must be, e.g. 'Mon 3, Wed 4'. Classes beyond those listed go anywhere.",
    ],
  },
  teachers: {
    name: "Teachers",
    headers: [
      "Initials", "Name", "Department", "Rank",
      "Min classes (CAS)", "Max classes", "Off-day",
      "Teaches other departments", "Other departments", "Papers they can teach",
      "Unavailable times", "Max classes per day", "Max classes in a row",
    ],
    optional: [
      "Teaches other departments", "Other departments", "Papers they can teach",
      "Unavailable times", "Max classes per day", "Max classes in a row",
    ],
    help: [
      "Initials must be unique — they identify the teacher throughout the app.",
      "Min classes (CAS): the weekly classes this teacher MUST get for CAS. Max: their weekly cap.",
      "Off-day: the weekly preparation day (e.g. Wednesday). Leave blank if none.",
      "Teaches other departments (optional): Yes or No. Other departments: which ones, separated by commas; blank means any.",
      "Papers they can teach (optional): paper titles or subjects, separated by commas. Blank means every paper of their departments.",
      "Unavailable times (optional): besides the off-day, e.g. 'Mon 1-3, Fri'. A day alone means the whole day.",
      "Max classes per day (optional): leave blank for no daily limit.",
      "Max classes in a row (optional): only for a teacher whose limit differs from the college's (4, unless changed on the Week page).",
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
    headers: [
      "Room", "Capacity", "Type",
      "Home departments", "Only for home departments", "Unavailable times",
    ],
    optional: ["Home departments", "Only for home departments", "Unavailable times"],
    help: [
      "Type: Lecture (default), Lab, Seminar — or your own labels. Must match 'Room type' used in Papers.",
      "Home departments (optional): who gets this room first, separated by commas. Other departments use it when it is free.",
      "Only for home departments (optional): Yes keeps everyone else out. Blank means No.",
      "Unavailable times (optional): e.g. 'Mon 1-3, Fri'. A day alone means the whole day.",
    ],
  },
  offerings: {
    name: "Courses offered",
    headers: ["Department", "Course Type", "Semesters", "Min classes per week"],
    optional: ["Semesters", "Min classes per week"],
    help: [
      "Optional sheet: one row per department and course type it offers, e.g. English | AEC | 1, 3 | 8.",
      "Once a department has a row here, it offers ONLY what is listed. Leave out IDC, and the app warns if any student is given its IDC.",
      "Semesters: separated by commas. Blank means every semester.",
      "Min classes per week (optional): the least the timetable must give it. The Check page warns when there are fewer.",
      "Course Type = ALL sets a minimum for the department as a whole.",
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
