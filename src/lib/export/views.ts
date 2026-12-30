/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Turns the saved timetable draft into flat, format-neutral "view tables" —
// one per master / semester / cohort / department / room — that the xlsx, pdf and docx
// exporters all render the same way. Pure functions, no I/O, so they can be
// exercised anywhere (browser page, API route, tests).

import { gridFor } from "@/lib/model/breaks";
import { periodTime, shortBreakAfter } from "@/lib/model/times";
import { GeneralSettings, TimeGrid } from "@/lib/model/types";
import type {
  AssignmentsDoc,
  Placement,
  Section,
  TimetableDraft,
} from "@/lib/solver/types";

export type ViewKind = "master" | "semester" | "cohort" | "department" | "room";

export type ExportView = {
  id: string; // "master" | "semester:1" | "cohort:Sem 1 · English" | "department:Hindi" | "room:Room 12"
  kind: ViewKind;
  title: string; // heading used in every export format
  sheetName: string; // xlsx worksheet name (already sanitised + deduped)
};

export type CellEntry = {
  text: string;
  contd: boolean; // continuation cell of a multi-period class
};

export type ViewTable = {
  title: string;
  sheetName: string;
  days: { name: string; periods: number; breakPeriods: number[] }[];
  // the periods in order, with any short break between two of them (period null)
  lines: { period: number | null; after: number; label: string }[];
  /** entries per cell, keyed "DayName|periodNumber" */
  cells: Map<string, CellEntry[]>;
};

/** Title of the one table with every class; the exporters list missing classes under it. */
export const WHOLE_COLLEGE = "Whole college";

const semesterLabel = (semester: number) => `Semester ${semester}`;

/** Whose classes these are: the semesters of the students, else the paper's own. */
const semestersOf = (s: Section): number[] =>
  s.claims.length > 0 ? [...new Set(s.claims.map((c) => c.semester))] : [s.semester];

const cohortLabel = (semester: number, major: string) =>
  `Sem ${semester} · ${major}`;

/** Excel sheet names: max 31 chars, none of  : \ / ? * [ ]  — and unique. */
function sheetNames(titles: string[]): string[] {
  const used = new Set<string>();
  return titles.map((t) => {
    const clean = t.replace(/[:\\/?*[\]]/g, "·").trim().slice(0, 28) || "Sheet";
    const base = clean.toLowerCase() === "history" ? `${clean} dept` : clean; // Excel keeps "History" for itself
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) name = `${base.slice(0, 25)} ${n++}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** Every exportable view of a draft: master first, then semesters, cohorts, departments, rooms. */
export function listViews(draft: TimetableDraft): ExportView[] {
  const cohorts = new Map<string, string>();
  const departments = new Set<string>();
  draft.sections.forEach((s) => {
    departments.add(s.department);
    s.claims.forEach((c) =>
      cohorts.set(`${c.semester}|${c.major}`, cohortLabel(c.semester, c.major))
    );
  });
  const semesters = [...new Set(draft.sections.flatMap(semestersOf))].sort((a, b) => a - b);
  const rooms = [...new Set(draft.placements.map((p) => p.room))].sort();

  const views: Omit<ExportView, "sheetName">[] = [
    { id: "master", kind: "master", title: WHOLE_COLLEGE },
    ...semesters.map((n) => ({
      id: `semester:${n}`,
      kind: "semester" as const,
      title: semesterLabel(n),
    })),
    ...[...cohorts.values()].sort().map((label) => ({
      id: `cohort:${label}`,
      kind: "cohort" as const,
      title: label,
    })),
    ...[...departments].sort().map((d) => ({
      id: `department:${d}`,
      kind: "department" as const,
      title: `${d} (department)`,
    })),
    ...rooms.map((r) => ({
      id: `room:${r}`,
      kind: "room" as const,
      title: `${r} (room)`,
    })),
  ];
  const names = sheetNames(views.map((v) => v.title.replace(" (department)", "")));
  return views.map((v, i) => ({ ...v, sheetName: names[i] }));
}

/** The classes a timetable is missing (shown as a note on master exports). */
export function unplacedLabels(draft: TimetableDraft): string[] {
  const byId = new Map(draft.sections.map((s) => [s.id, s]));
  return draft.unplaced.map((u) => {
    const s = byId.get(u.sectionId);
    if (!s) return u.sectionId;
    const suffix =
      s.sessionsPerWeek > 1 ? ` (class ${u.session + 1} of ${s.sessionsPerWeek})` : "";
    return `${s.label}${suffix}`;
  });
}

function entryText(
  view: ExportView,
  s: Section,
  p: Placement,
  initials: string
): string | null {
  const withInitials = (base: string) => (initials ? `${base} · ${initials}` : base);
  switch (view.kind) {
    case "master":
      return withInitials(`${s.label} · ${s.department} · ${p.room}`);
    case "semester":
      return semestersOf(s).some((n) => semesterLabel(n) === view.title)
        ? withInitials(`${s.label} · ${s.department} · ${p.room}`)
        : null;
    case "cohort": {
      const match = s.claims.some(
        (c) => cohortLabel(c.semester, c.major) === view.title
      );
      return match ? withInitials(`${s.label} · ${p.room}`) : null;
    }
    case "department":
      return view.title === `${s.department} (department)`
        ? withInitials(`${s.label} · ${p.room}`)
        : null;
    case "room":
      return view.title === `${p.room} (room)`
        ? withInitials(`${s.label} · ${s.department}`)
        : null;
  }
}

export function buildViewTable(
  view: ExportView,
  draft: TimetableDraft,
  assignments: AssignmentsDoc | null,
  grid: TimeGrid,
  includeInitials: boolean
): ViewTable {
  const byId = new Map(draft.sections.map((s) => [s.id, s]));
  const semester =
    view.kind === "cohort" || view.kind === "semester"
      ? /^Sem(?:ester)? (\d+)/.exec(view.title)?.[1]
      : undefined;
  const days = gridFor(grid, semester ? Number(semester) : null).days
    .filter((d) => d.enabled)
    .map((d) => ({ name: d.name, periods: d.periods, breakPeriods: d.breakPeriods }));
  const maxPeriods = Math.max(0, ...days.map((d) => d.periods));
  const lines = Array.from({ length: maxPeriods }, (_, i) => i + 1).flatMap((p) => {
    const time = periodTime(grid, p);
    const pause = p < maxPeriods ? shortBreakAfter(grid, p) : null;
    return [
      { period: p as number | null, after: p, label: time ? `P${p}\n${time}` : `P${p}` },
      ...(pause ? [{ period: null, after: p, label: pause }] : []),
    ];
  });

  const cells = new Map<string, CellEntry[]>();
  draft.placements.forEach((p) => {
    const s = byId.get(p.sectionId);
    if (!s) return;
    const initials = includeInitials
      ? (assignments?.teachers?.[`${p.sectionId}#${p.session}`] ?? "").trim()
      : "";
    const text = entryText(view, s, p, initials);
    if (text === null) return;
    for (let k = 0; k < s.periodsPerSession; k++) {
      const key = `${p.day}|${p.period + k}`;
      const list = cells.get(key) ?? [];
      list.push(
        k === 0
          ? { text, contd: false }
          : { text: `↳ ${s.label} (contd.)`, contd: true }
      );
      cells.set(key, list);
    }
  });
  cells.forEach((list) => list.sort((a, b) => a.text.localeCompare(b.text)));

  return { title: view.title, sheetName: view.sheetName, days, lines, cells };
}

/* ---------- shared row/column walker for the renderers ---------- */

export type Orientation = "days-across" | "days-down";

export type FlatTable = {
  title: string;
  heading?: string; // college name and starting date, above every table
  sheetName: string;
  head: string[]; // first cell is the stub ("Period" / "Day")
  rows: string[][]; // rows[i][0] is the row label; cells are "\n"-joined entries
};

/** "Name of College · In effect from 1 July 2026", or undefined when neither is set. */
export function printHeading(general: GeneralSettings): string | undefined {
  const [y, m, d] = (general.startDate ?? "").split("-").map(Number);
  const date =
    y && m && d
      ? new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
      : "";
  return [general.collegeName, date && `In effect from ${date}`].filter(Boolean).join(" · ") || undefined;
}

const BREAK = "— Break —";

export function flattenTable(t: ViewTable, orientation: Orientation): FlatTable {
  const cellText = (day: (typeof t.days)[number], { period, after }: (typeof t.lines)[number]) => {
    if (period === null) return after < day.periods ? BREAK : "";
    if (period > day.periods) return "";
    const list = (t.cells.get(`${day.name}|${period}`) ?? []).map((e) => e.text);
    if (day.breakPeriods.includes(period)) list.unshift(BREAK);
    return list.join("\n");
  };
  if (orientation === "days-across") {
    return {
      title: t.title,
      sheetName: t.sheetName,
      head: ["Period", ...t.days.map((d) => d.name)],
      rows: t.lines.map((line) => [line.label, ...t.days.map((d) => cellText(d, line))]),
    };
  }
  return {
    title: t.title,
    sheetName: t.sheetName,
    head: ["Day", ...t.lines.map((line) => line.label)],
    rows: t.days.map((d) => [d.name, ...t.lines.map((line) => cellText(d, line))]),
  };
}
