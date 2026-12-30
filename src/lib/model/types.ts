/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The shared data model. Everything the user enters — via spreadsheet upload
// or forms — is parsed into these shapes, validated, stored in Supabase as
// JSON documents, and later consumed by the feasibility checker and solver.

/* ---------- Settings ---------- */

export type TimeGridDay = {
  name: string; // "Monday" … "Sunday"
  enabled: boolean;
  periods: number; // teaching periods on this day
  breakPeriods: number[]; // the college's break: period numbers without classes
};

export type TimeGrid = {
  periodMinutes: number; // length of one period
  days: TimeGridDay[];
  // semesters whose break differs from the college's: semester → period, or 0
  // for no break. Applies on every working day. Read it through breaks.ts.
  semesterBreaks?: Record<number, number>;
  // for display and printouts only; read them through times.ts
  dayStart?: string; // "09:30", when period 1 starts
  shortBreaks?: { after: number; minutes: number }[]; // pauses between two periods
};

export type GeneralSettings = {
  semestersRunning: number[]; // e.g. [1,3,5,7] — solved together
  onePaperSessionPerDay: boolean; // hard rule by default, relaxable
  maxInRow?: number; // most successive classes for a teacher; see DEFAULT_IN_ROW
  avoidLongGaps?: boolean; // on unless switched off
  deptsAllot?: boolean; // departments share out their own classes; see planningData
  extraClasses?: ExtraRow[]; // classes given on top of the papers; see extras.ts
  // for printouts only
  collegeName?: string;
  startDate?: string; // "2026-07-01"
};

export type ExtraRow = { department: string; semester: number; count: number }; // count: per week

export const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export function defaultTimeGrid(): TimeGrid {
  return {
    periodMinutes: 60,
    days: DAY_NAMES.map((name) => ({
      name,
      enabled: name !== "Sunday",
      periods: name === "Saturday" ? 5 : 7,
      breakPeriods: [],
    })),
  };
}

export const DEFAULT_IN_ROW = 4;

export function defaultGeneralSettings(): GeneralSettings {
  return { semestersRunning: [1, 3, 5, 7], onePaperSessionPerDay: true };
}

/* ---------- Uploaded datasets ---------- */

// One row of the subject-combination structure.
// major = "ALL" means the row applies to every major of that semester, except
// those with their own row for the same component (see rowMajors in lookup.ts)
// (typical for AEC / CVAC). options holds one subject name if fixed, or
// several if the student chooses one of them. An option written "English +
// History" is a pair: whoever chooses it takes both subjects.
export type CombinationRow = {
  semester: number;
  major: string;
  component: string; // "Major", "Minor 1", "IDC", "AEC I", "CVAC", …
  compulsory: boolean;
  options: string[];
};

export type PaperRow = {
  name: string; // display name: the custom title, or paperDisplayName(...)
  title?: string; // custom display title ("" = auto-generated)
  department: string; // the department that teaches the paper
  subject: string; // must match the option text used in Combinations
  semester: number;
  // base course type this paper serves: Major/Minor/IDC/AEC/CVAC…, or several
  // for a class shared by different groups ("Major + CC")
  component: string;
  sessionsPerWeek: number;
  periodsPerSession: number; // 2 = double period / practical
  roomType: string; // "" = any lecture room
  maxGroup?: number; // most students in one class, e.g. a lab batch; 0 = no limit
  sameTime?: string; // papers with the same label meet at the same time
  fixedTimes?: string; // "Mon 3, Wed 4": when its weekly classes must be
};

// The auto-generated display name of a paper without a custom title.
export function paperDisplayName(
  subject: string,
  component: string,
  semester: number
): string {
  return `${subject} — ${component} (Sem ${semester})`;
}

export type TeacherRow = {
  initials: string;
  name: string;
  department: string;
  rank: string;
  casMinPerWeek: number; // CAS-required minimum classes per week
  maxPerWeek: number;
  offDay: string; // weekly preparation day, "" = none
  multiDept?: boolean; // also teaches in other departments
  otherDepartments?: string[]; // which ones; empty = any
  papers?: string[]; // papers or subjects they can teach; empty = all
  unavailable?: string; // "Mon 1-3, Fri", besides the off-day
  maxPerDay?: number; // 0 = no limit
  maxInRow?: number; // most successive classes; 0 = the college's usual limit
};

// component + option empty  → the row is the major's TOTAL strength.
// component + option filled → headcount that chose that option.
export type EnrolmentRow = {
  semester: number;
  major: string;
  component: string;
  option: string;
  students: number;
};

export type RoomRow = {
  room: string;
  capacity: number;
  type: string; // "Lecture" (default), "Lab", "Seminar", …
  homeDepartments?: string[]; // departments that get this room first
  homeOnly?: boolean; // true = nobody else may use it
  unavailable?: string; // "Mon 1-3, Fri"
};

// What a department offers, and the least it must teach. Optional.
export type OfferingRow = {
  department: string;
  component: string; // course type; "" or ALL = the department as a whole
  semesters: string; // "1, 3"; "" = every semester
  minPerWeek: number; // least classes a week; 0 = not stated
};

export type Datasets = {
  combinations: CombinationRow[];
  papers: PaperRow[];
  teachers: TeacherRow[];
  enrolment: EnrolmentRow[];
  rooms: RoomRow[];
  offerings?: OfferingRow[]; // missing in data saved before version 1.2
};

export const DATASET_KEYS = [
  "combinations",
  "papers",
  "teachers",
  "enrolment",
  "rooms",
  "offerings",
] as const;
export type DatasetKey = (typeof DATASET_KEYS)[number];

/* ---------- Validation ---------- */

export type ValidationIssue = {
  severity: "error" | "warning";
  sheet: string;
  row?: number; // spreadsheet row number (1-based, incl. header) when known
  message: string;
};

/* ---------- Helpers ---------- */

// "Minor 2" → "Minor", "AEC II" → "AEC": papers declare the base word,
// combinations may number their components. Trailing arabic or roman
// numerals are ignored when matching.
export function baseComponent(component: string): string {
  return component
    .trim()
    .replace(/\s+(?:\d+|[ivxIVX]+)$/, "")
    .trim()
    .toLowerCase();
}

export function normName(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}
