/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Validation of uploaded data, in plain language.
// "error"   → blocks saving (the data is contradictory or unusable)
// "warning" → saved anyway, but the user should know (e.g. a subject has no
//             matching paper yet — maybe it arrives in a later upload)

import {
  CombinationRow,
  Datasets,
  TimeGrid,
  ValidationIssue,
  normName,
} from "./types";
import { paperFinder, rowMajors } from "./lookup";
import { offeringConflicts } from "./offerings";
import { namedFor } from "./staffing";
import { parseTimes } from "./times";

const MAX_SEMESTER = 8;

export function validateDatasets(
  data: Datasets,
  timeGrid: TimeGrid | null
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (sheet: string, row: number | undefined, message: string) =>
    issues.push({ severity: "error", sheet, row, message });
  const warn = (sheet: string, row: number | undefined, message: string) =>
    issues.push({ severity: "warning", sheet, row, message });

  // "Mon 1-3, Fri" columns: anything unreadable, or outside the week, is said
  const checkTimes = (sheet: string, row: number, whose: string, column: string, text?: string) => {
    const { times, bad } = parseTimes(text);
    if (bad.length > 0)
      err(sheet, row, `${whose}: "${bad.join(", ")}" in ${column} is not a time. Write a day and period, like "Mon 3" or "Mon 1-3, Wed 5".`);
    times.forEach((t) => {
      const day = timeGrid?.days.find((d) => d.name === t.day);
      if (day && (!day.enabled || (t.period ?? 1) > day.periods))
        warn(sheet, row, `${whose}: ${column} mentions ${t.day}${t.period === null ? "" : ` P${t.period}`}, which is outside your week.`);
    });
    return times;
  };
  const count = (n: number | undefined) => n === undefined || (Number.isInteger(n) && n >= 0);

  /* ---------- Combinations ---------- */
  const comboKeys = new Set<string>();
  data.combinations.forEach((c, i) => {
    const row = i + 2; // +1 for header, +1 for 1-based
    if (!Number.isInteger(c.semester) || c.semester < 1 || c.semester > MAX_SEMESTER)
      err("Combinations", row, `Semester must be a whole number between 1 and ${MAX_SEMESTER} (found "${c.semester}").`);
    if (!c.major) err("Combinations", row, "Major is blank. Use the major's name, or ALL for a college-wide component.");
    if (!c.component) err("Combinations", row, "Component is blank (e.g. Major, Minor 1, IDC, AEC I, CVAC).");
    if (c.options.length === 0)
      err("Combinations", row, "Options is blank. Give one subject, or several separated by commas if students choose.");
    const key = `${c.semester}|${normName(c.major)}|${normName(c.component)}`;
    if (comboKeys.has(key))
      err("Combinations", row, `Duplicate row: Semester ${c.semester}, ${c.major}, ${c.component} appears more than once.`);
    comboKeys.add(key);
  });

  /* ---------- Papers ---------- */
  const paperNames = new Set<string>();
  data.papers.forEach((p, i) => {
    const row = i + 2;
    if (!p.subject && !p.department)
      err("Papers", row, `"Subject or Paper Name" is blank.`);
    if (!p.component)
      err("Papers", row, `Paper "${p.name}": Course Type is blank (Major, Minor, IDC, AEC, CVAC…).`);
    if (paperNames.has(normName(p.name)))
      err("Papers", row, `Two rows both come out as "${p.name}". If they are different papers, give each its own Title; if not, merge them into one row.`);
    paperNames.add(normName(p.name));
    if (!p.department) err("Papers", row, `Paper "${p.name}" has no "Department offered by".`);
    if (!Number.isInteger(p.semester) || p.semester < 1 || p.semester > MAX_SEMESTER)
      err("Papers", row, `Paper "${p.name}": Semester must be 1–${MAX_SEMESTER}.`);
    if (!Number.isInteger(p.sessionsPerWeek) || p.sessionsPerWeek < 1 || p.sessionsPerWeek > 20)
      err("Papers", row, `Paper "${p.name}": Sessions per week must be a whole number from 1 to 20.`);
    if (!Number.isInteger(p.periodsPerSession) || p.periodsPerSession < 1 || p.periodsPerSession > 4)
      err("Papers", row, `Paper "${p.name}": Periods per session must be 1–4 (2 = double period).`);
    if (!count(p.maxGroup))
      err("Papers", row, `Paper "${p.name}": Largest group size must be a whole number, or blank for no limit.`);
    const times = checkTimes("Papers", row, `Paper "${p.name}"`, "Fixed times", p.fixedTimes);
    if (times.some((t) => t.period === null))
      err("Papers", row, `Paper "${p.name}": Fixed times needs a period as well as a day, like "Mon 3".`);
    if (times.length > p.sessionsPerWeek)
      err("Papers", row, `Paper "${p.name}" has ${times.length} fixed times but only ${p.sessionsPerWeek} sessions a week.`);
    if (p.sameTime) {
      const label = normName(p.sameTime);
      const first = data.papers.find((x) => x.sameTime && normName(x.sameTime) === label)!;
      if (first.sessionsPerWeek !== p.sessionsPerWeek || first.periodsPerSession !== p.periodsPerSession)
        err("Papers", row, `"${p.name}" and "${first.name}" are both in same-time group "${p.sameTime}", so they need the same sessions per week and periods per session.`);
      if (!data.papers.some((x) => x !== p && x.sameTime && normName(x.sameTime) === label))
        warn("Papers", row, `"${p.name}" is the only paper in same-time group "${p.sameTime}". Check the spelling on the others.`);
    }
  });

  /* ---------- Teachers ---------- */
  const knownDepts = new Set(
    [...data.papers, ...data.teachers].map((x) => normName(x.department))
  );
  const initials = new Set<string>();
  const enabledDays = new Set(
    (timeGrid?.days ?? []).filter((d) => d.enabled).map((d) => normName(d.name))
  );
  data.teachers.forEach((t, i) => {
    const row = i + 2;
    if (!t.initials) err("Teachers", row, "Initials are blank — they identify the teacher everywhere in the app.");
    if (initials.has(normName(t.initials)))
      err("Teachers", row, `Initials "${t.initials}" are used twice. Make them unique (e.g. add a middle initial).`);
    initials.add(normName(t.initials));
    if (!t.department) err("Teachers", row, `${t.initials || "A teacher"} has no Department.`);
    if (!Number.isInteger(t.casMinPerWeek) || t.casMinPerWeek < 0)
      err("Teachers", row, `${t.initials}: "Min classes (CAS)" must be a whole number (0 or more).`);
    if (!Number.isInteger(t.maxPerWeek) || t.maxPerWeek < 1)
      err("Teachers", row, `${t.initials}: "Max classes" must be a whole number of at least 1.`);
    if (t.casMinPerWeek > t.maxPerWeek)
      err("Teachers", row, `${t.initials}: CAS minimum (${t.casMinPerWeek}) is higher than the maximum (${t.maxPerWeek}).`);
    if (t.offDay && timeGrid && !enabledDays.has(normName(t.offDay)))
      warn("Teachers", row, `${t.initials}'s off-day is "${t.offDay}", which is not an enabled working day in your time grid.`);
    checkTimes("Teachers", row, t.initials, "Unavailable times", t.unavailable);
    if (!count(t.maxPerDay))
      err("Teachers", row, `${t.initials}: "Max classes per day" must be a whole number, or blank for no limit.`);
    if (!count(t.maxInRow))
      err("Teachers", row, `${t.initials}: "Max classes in a row" must be a whole number, or blank for the college's limit.`);
    (t.otherDepartments ?? []).forEach((d) => {
      if (!knownDepts.has(normName(d)))
        warn("Teachers", row, `${t.initials}: no paper or teacher belongs to the department "${d}". Check the spelling.`);
    });
    (t.papers ?? []).forEach((name) => {
      if (!data.papers.some((p) => normName(p.name) === normName(name) || normName(p.subject) === normName(name)))
        warn("Teachers", row, `${t.initials}: "${name}" in Papers they can teach matches no paper title or subject.`);
    });
  });

  /* ---------- Rooms ---------- */
  const roomNames = new Set<string>();
  data.rooms.forEach((r, i) => {
    const row = i + 2;
    if (!r.room) err("Rooms", row, "Room name is blank.");
    if (roomNames.has(normName(r.room)))
      err("Rooms", row, `Room "${r.room}" is listed twice.`);
    roomNames.add(normName(r.room));
    if (!Number.isInteger(r.capacity) || r.capacity < 1)
      err("Rooms", row, `Room "${r.room}": capacity must be a whole number of at least 1.`);
    checkTimes("Rooms", row, `Room "${r.room}"`, "Unavailable times", r.unavailable);
    (r.homeDepartments ?? []).forEach((d) => {
      if (!knownDepts.has(normName(d)))
        warn("Rooms", row, `Room "${r.room}" is home to "${d}", but no paper or teacher belongs to that department. Check the spelling.`);
    });
    if (r.homeOnly && (r.homeDepartments ?? []).length === 0)
      warn("Rooms", row, `Room "${r.room}" is only for its home departments, but none is named, so anyone may use it.`);
  });

  /* ---------- Enrolment ---------- */
  const totals = new Map<string, number>(); // "sem|major" → students
  data.enrolment.forEach((e, i) => {
    const row = i + 2;
    if (!e.major) err("Enrolment", row, "Major is blank.");
    if (!Number.isInteger(e.semester) || e.semester < 1 || e.semester > MAX_SEMESTER)
      err("Enrolment", row, `Semester must be 1–${MAX_SEMESTER}.`);
    if (!Number.isInteger(e.students) || e.students < 0)
      err("Enrolment", row, `Students must be a whole number (found "${e.students}").`);
    const isTotal = !e.component && !e.option;
    if (isTotal) {
      const key = `${e.semester}|${normName(e.major)}`;
      if (totals.has(key))
        err("Enrolment", row, `Two TOTAL rows for ${e.major} (Sem ${e.semester}). Keep one.`);
      totals.set(key, e.students);
    } else if (!e.component || !e.option) {
      err("Enrolment", row, "Fill BOTH Component and Option for an option-count row, or leave BOTH blank for a total row.");
    }
  });

  // Option counts should not exceed the major's total
  const optionSums = new Map<string, number>(); // "sem|major|component" → sum
  data.enrolment.forEach((e) => {
    if (e.component && e.option) {
      const key = `${e.semester}|${normName(e.major)}|${normName(e.component)}`;
      optionSums.set(key, (optionSums.get(key) ?? 0) + e.students);
    }
  });
  optionSums.forEach((sum, key) => {
    const [sem, major, component] = key.split("|");
    const total = totals.get(`${sem}|${major}`);
    if (total !== undefined && sum > total)
      warn("Enrolment", undefined,
        `For ${major} (Sem ${sem}), the ${component} option counts add up to ${sum}, more than the total strength ${total}.`);
  });

  // Option-count rows must name something the major is actually offered
  const majorsOf = rowMajors(data.combinations);
  data.enrolment.forEach((e, i) => {
    if (!e.component || !e.option || data.combinations.length === 0) return;
    const offered = data.combinations.filter(
      (c) =>
        c.semester === e.semester &&
        normName(c.component) === normName(e.component) &&
        majorsOf(c).some((m) => normName(m) === normName(e.major))
    );
    if (!offered.some((c) => c.options.some((o) => normName(o) === normName(e.option))))
      warn("Enrolment", i + 2,
        `${e.major} (Sem ${e.semester}) is not offered "${e.option}" as ${e.component}, so this count is ignored. Check the spelling against Combinations.`);
  });

  /* ---------- Courses offered ---------- */
  const sheet = "Courses offered";
  (data.offerings ?? []).forEach((o, i) => {
    const row = i + 2;
    if (!o.department) err(sheet, row, "Department is blank.");
    else if (!knownDepts.has(normName(o.department)))
      warn(sheet, row, `No paper or teacher belongs to the department "${o.department}". Check the spelling.`);
    if (/[^\d\s,;&]/.test(o.semesters) || (o.semesters.match(/\d+/g) ?? []).some((s) => +s < 1 || +s > MAX_SEMESTER))
      err(sheet, row, `Semesters must be numbers from 1 to ${MAX_SEMESTER} separated by commas (found "${o.semesters}").`);
    if (!count(o.minPerWeek))
      err(sheet, row, "Min classes per week must be a whole number, or blank.");
  });
  offeringConflicts(data, Array.from({ length: MAX_SEMESTER }, (_, i) => i + 1)).forEach((m) =>
    warn(sheet, undefined, m)
  );

  /* ---------- Cross-references ---------- */
  crossChecks(data, issues);

  return issues;
}

function crossChecks(data: Datasets, issues: ValidationIssue[]) {
  const warn = (sheet: string, message: string) =>
    issues.push({ severity: "warning", sheet, message });

  // 1. Every combination option should have a matching paper
  const findPapers = paperFinder(data.papers);
  const missing = new Set<string>();
  data.combinations.forEach((c: CombinationRow) =>
    c.options.forEach((option) =>
      findPapers(option, c.component, c.semester).missing.forEach((subject) =>
        missing.add(`${subject} as ${c.component} in Semester ${c.semester}`)
      )
    )
  );
  missing.forEach((m) =>
    warn("Combinations", `No paper found for ${m}. Add it to the Papers sheet ("Subject or Paper Name" + Course Type + Semester must match).`)
  );

  // 2. Every paper's department should have at least one teacher
  const deptless = new Set<string>();
  data.papers.forEach((p) => {
    if (data.teachers.length > 0 && !data.teachers.some((t) => namedFor(t, p.department)))
      deptless.add(p.department);
  });
  deptless.forEach((d) =>
    warn("Papers", `Department "${d}" has papers but no teachers in the Teachers sheet.`)
  );

  // 3. Majors in combinations should have an enrolment total, and vice versa
  const comboMajors = new Set(
    data.combinations.filter((c) => normName(c.major) !== "all")
      .map((c) => `${c.semester}|${normName(c.major)}`)
  );
  const enrolTotals = new Set(
    data.enrolment.filter((e) => !e.component && !e.option)
      .map((e) => `${e.semester}|${normName(e.major)}`)
  );
  comboMajors.forEach((key) => {
    if (data.enrolment.length > 0 && !enrolTotals.has(key)) {
      const [sem, major] = key.split("|");
      warn("Enrolment", `No TOTAL student count for ${major} (Sem ${sem}). Room-capacity checks need it.`);
    }
  });
  enrolTotals.forEach((key) => {
    if (data.combinations.length > 0 && !comboMajors.has(key)) {
      const [sem, major] = key.split("|");
      warn("Enrolment", `Enrolment lists ${major} (Sem ${sem}), but the Combinations sheet has no such major.`);
    }
  });
}
