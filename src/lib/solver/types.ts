/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Shared shapes for the section planner and the solver engine.
//
// A SECTION is one schedulable class: a paper, delivered to a set of
// student-group claims, needing N sessions/week. The solver's job is to give
// every session of every section a (day, period, room) such that no hard
// constraint breaks. Teachers are NOT assigned here — the master timetable
// allocates slots to departments (per the agreed model); the only teacher
// influence is each department's per-day concurrency limit.

export type Claim = {
  semester: number;
  major: string;
  component: string; // as written in combinations ("Minor 1", "AEC II", …)
  option: string; // the chosen subject
  attendees: number | null; // null = unknown strength
  part?: string; // "A", "B"… when one cohort-claim had to be split
};

export type Section = {
  id: string;
  label: string; // display name, e.g. "Sociology — Minor (Sem 1) · Sec 2"
  paper: string;
  department: string;
  semester: number;
  sessionsPerWeek: number;
  periodsPerSession: number;
  roomType: string; // "" = any room
  size: number | null; // summed known attendees
  claims: Claim[];
};

export type Placement = {
  sectionId: string;
  session: number; // 0 … sessionsPerWeek-1
  day: string;
  period: number; // first period; occupies periodsPerSession consecutive ones
  room: string;
};

export type Unplaced = {
  sectionId: string;
  session: number;
  // how many candidate slots each obstacle ruled out — the plain-language
  // explanation of WHY this session found no home
  reasons: Record<string, number>;
};

export type SolveInput = {
  sections: Section[];
  rooms: { room: string; capacity: number; type: string }[];
  days: { day: string; periods: number[] }[]; // periods open to at least one semester
  breaks: Record<number, Record<string, number[]>>; // semester → day → its break periods
  deptAvailability: Record<string, Record<string, number>>; // dept → day → teachers present
  onePaperSessionPerDay: boolean;
};

export type SolveResult = {
  placements: Placement[];
  unplaced: Unplaced[];
  softScore: number; // lower is better
  restartsUsed: number;
  elapsedMs: number;
};

export type TimetableDraft = {
  generatedAt: string;
  editedAt?: string; // set whenever the editor saves changes
  sections: Section[];
  placements: Placement[];
  unplaced: Unplaced[];
  softScore: number;
  planWarnings: string[];
  locks?: string[]; // "sectionId#session" entries pinned in the editor
  dataStamp?: string; // fingerprint of the data and settings it was made from
};

// A named snapshot of the timetable, saved from the editor. Sections are
// stored inside the snapshot so old versions stay readable even after the
// underlying data (and hence section ids) change.
export type TimetableVersion = {
  id: string;
  name: string;
  savedAt: string;
  sections: Section[];
  placements: Placement[];
  locks: string[];
};

// Department → teacher assignments, keyed by "sectionId#session".
// The value is the teacher's initials (comma-separated when shared).
export type AssignmentsDoc = {
  maxConsecutive: number; // warn when a teacher exceeds this many classes in a row
  teachers: Record<string, string>;
};
