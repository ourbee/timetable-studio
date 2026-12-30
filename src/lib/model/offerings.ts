/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// What each department offers: "English: Major, Minor, MDC, and AEC in
// semesters 1 and 3, but no IDC". Optional. A department with no rows on the
// Courses offered sheet is taken to offer whatever its papers say.

import { CombinationRow, Datasets, OfferingRow, baseComponent, normName } from "./types";
import { paperComponents, paperFinder, rowMajors } from "./lookup";

/** A row for the department as a whole: a minimum, not a course type. */
export const isWhole = (o: OfferingRow): boolean => ["", "all"].includes(normName(o.component));

/** The semesters a row is about; empty = every semester. */
export const offeredIn = (o: OfferingRow): number[] => (o.semesters.match(/\d+/g) ?? []).map(Number);

const inSemester = (o: OfferingRow, semester: number) => {
  const list = offeredIn(o);
  return list.length === 0 || list.includes(semester);
};

/** "CVAC" on this sheet also covers CVAC-1 and CVAC-2. */
const matches = (offered: string, component: string) =>
  paperComponents(offered).some((o) =>
    paperComponents(component).some((c) => c === o || c.replace(/-\s*(\d+|[ivx]+)$/, "") === o)
  );

const rowsOf = (data: Datasets, department: string) =>
  (data.offerings ?? []).filter((o) => normName(o.department) === normName(department) && !isWhole(o));

/** False only when the department lists its courses and this is not one of them. */
export function offers(data: Datasets, department: string, component: string, semester: number): boolean {
  const rows = rowsOf(data, department);
  return (
    rows.length === 0 ||
    rows.some((o) => matches(o.component, component) && inSemester(o, semester))
  );
}

/** Does a paper of this course type and semester count towards the row? */
export const countsFor = (o: OfferingRow, component: string, semester: number): boolean =>
  inSemester(o, semester) &&
  (isWhole(o) || matches(o.component, component));

/** "AEC (Sem 1, 3)", for messages. */
export const offeringName = (o: OfferingRow): string => {
  const list = offeredIn(o);
  return (isWhole(o) ? "All courses" : o.component) + (list.length > 0 ? ` (Sem ${list.join(", ")})` : "");
};

/** Where the Combinations, Papers and Courses offered sheets contradict each other. */
export function offeringConflicts(data: Datasets, semesters: number[]): string[] {
  if ((data.offerings ?? []).length === 0) return [];
  const out: string[] = [];
  const find = paperFinder(data.papers);
  const majorsOf = rowMajors(data.combinations);

  // students can choose something the department does not teach
  const asked = new Map<string, { text: string; by: Set<string> }>();
  data.combinations.forEach((c: CombinationRow) => {
    if (!semesters.includes(c.semester)) return;
    c.options.forEach((option) => {
      const { papers, missing } = find(option, c.component, c.semester);
      // a subject without a paper is usually called after its department
      new Set([...papers.map((p) => p.department), ...missing]).forEach((dept) => {
        if (offers(data, dept, c.component, c.semester)) return;
        const type = baseComponent(c.component);
        const key = `${normName(dept)}|${type}|${c.semester}`;
        const entry = asked.get(key) ?? {
          text: `${dept} does not offer ${c.component} in Sem ${c.semester}, but the Combinations sheet gives it to`,
          by: new Set<string>(),
        };
        majorsOf(c).forEach((m) => entry.by.add(m));
        asked.set(key, entry);
      });
    });
  });
  asked.forEach(({ text, by }) => out.push(`${text} ${[...by].join(", ")}.`));

  // a course is promised, but no paper delivers it
  (data.offerings ?? []).forEach((o) => {
    if (isWhole(o)) return;
    const has = (semester: number | null) =>
      data.papers.some(
        (p) =>
          normName(p.department) === normName(o.department) &&
          countsFor(o, p.component, p.semester) &&
          (semester === null || p.semester === semester)
      );
    const listed = offeredIn(o).filter((s) => semesters.includes(s));
    const lacking = listed.filter((s) => !has(s));
    if (lacking.length > 0)
      out.push(`${o.department} offers ${o.component} in Sem ${lacking.join(", ")}, but the Papers sheet has no such paper.`);
    else if (offeredIn(o).length === 0 && !has(null))
      out.push(`${o.department} offers ${o.component}, but the Papers sheet has no such paper.`);
  });
  return out;
}
