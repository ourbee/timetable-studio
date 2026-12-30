/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Extra classes: slots a college gives a department on top of its papers, for
// tutorials or remedial classes. The department decides who takes them. Each
// belongs to one semester's students, so it meets when they are free.

import type { Claim, Section } from "@/lib/solver/types";
import { wholeStudents } from "./lookup";
import { Datasets, ExtraRow, baseComponent, normName } from "./types";
import { roomOpenTo } from "./staffing";

const isMajor = (c: Claim) => baseComponent(c.component) === "major";

/** Whose extra classes a department's would be in one semester. */
export type ExtraGroup = { semester: number; who: string; claims: Claim[] };

/**
 * The department's Major students of that semester. A department without a Major
 * there (Library Studies, say) gets the students of its paper with most classes.
 */
export function extraGroup(sections: Section[], department: string, semester: number): ExtraGroup | null {
  const own = sections.filter(
    (s) => !s.extra && s.semester === semester && normName(s.department) === normName(department)
  );
  if (own.length === 0) return null;
  const majors = own.filter((s) => s.claims.some(isMajor));
  const weekly = new Map<string, number>();
  own.forEach((s) => weekly.set(s.paper, (weekly.get(s.paper) ?? 0) + s.sessionsPerWeek));
  const busiest = [...weekly].sort((a, b) => b[1] - a[1])[0][0];
  const source = majors.length > 0 ? majors : own.filter((s) => s.paper === busiest);

  // The same students attend every Major paper, and a big group may be in parts:
  // add up the parts of one paper, but count each group of students once.
  const groups = new Map<string, { claim: Claim; perPaper: Map<string, number | null> }>();
  source.forEach((s) =>
    s.claims
      .filter((c) => majors.length === 0 || isMajor(c))
      .forEach((c) => {
        const key = [normName(c.major), normName(c.component), normName(c.option)].join("|");
        const g = groups.get(key) ?? { claim: { ...c, part: undefined }, perPaper: new Map() };
        const sofar = g.perPaper.get(s.paper);
        g.perPaper.set(s.paper, c.attendees === null || sofar === null ? null : (sofar ?? 0) + c.attendees);
        groups.set(key, g);
      })
  );
  const claims = [...groups.values()].map(({ claim, perPaper }) => {
    const sizes = [...perPaper.values()];
    return { ...claim, attendees: sizes.includes(null) ? null : Math.max(...(sizes as number[])) };
  });
  const kinds = new Set(claims.map((c) => c.component.replace(/\s+(?:\d+|[ivxIVX]+)$/, "")));
  return { semester, who: [...kinds].join("/"), claims };
}

/** The extra classes the settings ask for, as sections to schedule. */
export function extraSections(
  regular: Section[],
  rows: ExtraRow[],
  data: Datasets,
  semesters: number[]
): { sections: Section[]; warnings: string[] } {
  const sections: Section[] = [];
  const warnings: string[] = [];
  rows.forEach(({ department, semester, count }) => {
    if (count < 1 || !semesters.includes(semester)) return;
    const group = extraGroup(regular, department, semester);
    if (!group) {
      warnings.push(`Extra classes for ${department} (Sem ${semester}) are left out: it has no classes in that semester.`);
      return;
    }
    const label = `${department} Extra (Sem ${semester})`;
    const sizes = group.claims.map((c) => c.attendees);
    const known = sizes.filter((n) => n !== null);
    const size = known.length > 0 ? wholeStudents(known.reduce((a, b) => a + b, 0)) : null;
    const largest = Math.max(0, ...data.rooms.filter((r) => roomOpenTo(r, department)).map((r) => r.capacity));
    if (size !== null && size > largest)
      warnings.push(`${label}: its ${size} students do not fit in one room, so an extra class holds at most ${largest}.`);
    sections.push({
      id: `${normName(label)}#1`,
      label,
      paper: label,
      department,
      semester,
      sessionsPerWeek: count,
      periodsPerSession: 1,
      roomType: "",
      size: size === null ? null : Math.min(size, largest),
      claims: group.claims,
      extra: true,
    });
  });
  return { sections, warnings };
}
