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

const paperKey = (subject: string, component: string, semester: number) =>
  `${normName(subject)}|${baseComponent(component)}|${semester}`;

export type PaperFinder = (
  subject: string,
  component: string,
  semester: number
) => PaperRow[];

// A subject can run SEVERAL papers under one course type in one semester (a
// Semester V Major has four), and its students attend all of them — so the
// answer is always a list.
export function paperFinder(papers: PaperRow[]): PaperFinder {
  const index = new Map<string, PaperRow[]>();
  papers.forEach((p) => {
    const key = paperKey(p.subject || p.department, p.component, p.semester);
    const list = index.get(key);
    if (list) list.push(p);
    else index.set(key, [p]);
  });
  return (subject, component, semester) =>
    index.get(paperKey(subject, component, semester)) ?? [];
}

export type Headcount = {
  /** The major's total strength, or null when no TOTAL row exists. */
  strength(semester: number, major: string): number | null;
  /** Students of `major` attending `option` in this combination row. */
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
      return Math.ceil(Math.max(0, total - counted) / open);
    },
  };
}
