/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Look-ups shared by validation, the feasibility check and the section
// planner. They live in one place so the three can never disagree about which
// papers a combination needs or how many students attend a class.

import {
  CombinationRow,
  EnrolmentRow,
  PaperRow,
  baseComponent,
  normName,
} from "./types";

/**
 * Which majors a combination row applies to. A row naming a major applies to
 * that major. An ALL row applies to every major of its semester EXCEPT those
 * with their own row for the same component: the specific row replaces the
 * general one, so "ALL · AEC · English" plus "Fashion · AEC · Fashion" does
 * not put the Fashion students in both.
 */
export function rowMajors(combinations: CombinationRow[]): (row: CombinationRow) => string[] {
  const isAll = (major: string) => normName(major) === "all";
  const majors = new Map<number, Map<string, string>>(); // semester → norm → as written
  const own = new Set<string>(); // "semester|major|component"
  const ownKey = (semester: number, major: string, component: string) =>
    `${semester}|${normName(major)}|${normName(component)}`;
  combinations.forEach((c) => {
    if (isAll(c.major)) return;
    const list = majors.get(c.semester) ?? new Map<string, string>();
    if (!list.has(normName(c.major))) list.set(normName(c.major), c.major);
    majors.set(c.semester, list);
    own.add(ownKey(c.semester, c.major, c.component));
  });
  return (row) =>
    isAll(row.major)
      ? [...(majors.get(row.semester)?.values() ?? [])].filter(
          (m) => !own.has(ownKey(row.semester, m, row.component))
        )
      : [row.major];
}

const paperKey = (subject: string, component: string, semester: number) =>
  `${normName(subject)}|${component}|${semester}`;

// "Major + CC" is one class serving both course types
export const paperComponents = (component: string): string[] => [
  ...new Set([component, ...component.split(/[+/]/)].map(baseComponent).filter(Boolean)),
];

export type OptionPapers = {
  papers: PaperRow[];
  missing: string[]; // subjects of the option that have no paper
};

export type PaperFinder = (option: string, component: string, semester: number) => OptionPapers;

// A subject can run SEVERAL papers under one course type in one semester (a
// Semester V Major has four), and its students attend all of them, so the
// answer is always a list. A pair ("English + History") brings both subjects'.
export function paperFinder(papers: PaperRow[]): PaperFinder {
  const index = new Map<string, PaperRow[]>();
  papers.forEach((p) =>
    paperComponents(p.component).forEach((component) => {
      const key = paperKey(p.subject || p.department, component, p.semester);
      const list = index.get(key);
      if (list) list.push(p);
      else index.set(key, [p]);
    })
  );
  return (option, component, semester) => {
    const find = (subject: string) =>
      index.get(paperKey(subject, baseComponent(component), semester)) ?? [];
    const whole = find(option);
    if (whole.length > 0) return { papers: whole, missing: [] };
    const subjects = option.split("+").map((s) => s.trim()).filter(Boolean);
    return {
      papers: [...new Set(subjects.flatMap(find))],
      missing: subjects.filter((s) => find(s).length === 0),
    };
  };
}

/** A headcount as whole people. */
export const wholeStudents = (n: number): number => Math.ceil(n - 1e-6);

export type Headcount = {
  /** The major's total strength, or null when no TOTAL row exists. */
  strength(semester: number, major: string): number | null;
  /**
   * Students of `major` attending `option` in this combination row. An even share
   * may be a fraction: add the groups of a class up first, then use wholeStudents.
   * Rounding each small group up would make a shared class look far too big.
   */
  attendees(row: CombinationRow, major: string, option: string): number | null;
};

export function headcounts(enrolment: EnrolmentRow[]): Headcount {
  const totals = new Map<string, number>();
  const chosen = new Map<string, number>();
  const optionKey = (sem: number, major: string, component: string, option: string) =>
    `${sem}|${normName(major)}|${normName(component)}|${normName(option)}`;

  enrolment.forEach((e) => {
    if (!e.component && !e.option) totals.set(`${e.semester}|${normName(e.major)}`, e.students);
    else if (e.component && e.option)
      chosen.set(optionKey(e.semester, e.major, e.component, e.option), e.students);
  });

  const strength = (semester: number, major: string) =>
    totals.get(`${semester}|${normName(major)}`) ?? null;

  return {
    strength,
    attendees(row, major, option) {
      const known = (o: string) =>
        chosen.get(optionKey(row.semester, major, row.component, o));
      const total = strength(row.semester, major);
      if (row.options.length > 1) {
        const exact = known(option);
        if (exact !== undefined) return exact;
      }
      if (total === null) return null;
      if (row.options.length <= 1) return total;
      // Whoever is not counted under another option shares the rest evenly.
      const counted = row.options.reduce((s, o) => s + (known(o) ?? 0), 0);
      const open = row.options.filter((o) => known(o) === undefined).length;
      return Math.max(0, total - counted) / open;
    },
  };
}
