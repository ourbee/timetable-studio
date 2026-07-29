/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Section planning: turn the uploaded structure into concrete schedulable
// sections. Default policy (adjustable by hand later in the editor stage):
// merge every cohort that needs the same paper into shared sections, opening
// parallel sections only when the biggest suitable room overflows.

import {
  Datasets,
  GeneralSettings,
  TimeGrid,
  baseComponent,
  normName,
} from "@/lib/model/types";
import { Claim, Section, SolveInput } from "./types";

export type PlanResult = {
  sections: Section[];
  input: SolveInput;
  warnings: string[];
  semestersPlanned: number[];
};

export function buildPlan(
  data: Datasets,
  grid: TimeGrid,
  general: GeneralSettings
): PlanResult {
  const warnings: string[] = [];

  /* --- semesters with data --- */
  const withData = new Set(data.combinations.map((c) => c.semester));
  const semestersPlanned = general.semestersRunning.filter((s) => withData.has(s));

  /* --- cohorts and strengths --- */
  const cohortsBySem = new Map<number, string[]>();
  data.combinations.forEach((c) => {
    if (!semestersPlanned.includes(c.semester) || normName(c.major) === "all") return;
    const list = cohortsBySem.get(c.semester) ?? [];
    if (!list.some((m) => normName(m) === normName(c.major))) list.push(c.major);
    cohortsBySem.set(c.semester, list);
  });

  const totals = new Map<string, number>();
  data.enrolment.forEach((e) => {
    if (!e.component && !e.option) totals.set(`${e.semester}|${normName(e.major)}`, e.students);
  });
  const optionCounts = new Map<string, number>();
  data.enrolment.forEach((e) => {
    if (e.component && e.option)
      optionCounts.set(
        `${e.semester}|${normName(e.major)}|${normName(e.component)}|${normName(e.option)}`,
        e.students
      );
  });

  /* --- collect claims per paper --- */
  const paperIndex = new Map<string, Datasets["papers"][number]>();
  data.papers.forEach((p) =>
    paperIndex.set(
      `${normName(p.subject || p.department)}|${baseComponent(p.component)}|${p.semester}`,
      p
    )
  );

  const claimsByPaper = new Map<string, Claim[]>();
  data.combinations.forEach((c) => {
    if (!semestersPlanned.includes(c.semester)) return;
    const majors = normName(c.major) === "all" ? cohortsBySem.get(c.semester) ?? [] : [c.major];
    c.options.forEach((subject) => {
      const paper = paperIndex.get(
        `${normName(subject)}|${baseComponent(c.component)}|${c.semester}`
      );
      if (!paper) {
        warnings.push(`Skipped: no paper for ${subject} as ${c.component} (Sem ${c.semester}).`);
        return;
      }
      majors.forEach((major) => {
        const strength = totals.get(`${c.semester}|${normName(major)}`);
        let attendees: number | null = null;
        if (strength !== undefined) {
          attendees =
            c.options.length <= 1
              ? strength
              : (optionCounts.get(
                  `${c.semester}|${normName(major)}|${normName(c.component)}|${normName(subject)}`
                ) ?? Math.ceil(strength / c.options.length));
        }
        const list = claimsByPaper.get(normName(paper.name)) ?? [];
        list.push({ semester: c.semester, major, component: c.component, option: subject, attendees });
        claimsByPaper.set(normName(paper.name), list);
      });
    });
  });

  /* --- pack claims into sections (first-fit decreasing) --- */
  const sections: Section[] = [];

  claimsByPaper.forEach((claims, paperKey) => {
    const paper = data.papers.find((p) => normName(p.name) === paperKey)!;
    const pool = paper.roomType
      ? data.rooms.filter((r) => normName(r.type) === normName(paper.roomType))
      : data.rooms;
    const caps = pool.map((r) => r.capacity).sort((a, b) => b - a);
    const cap = caps[0] ?? 0;
    if (cap === 0) {
      warnings.push(
        `Skipped "${paper.name}": no room of type "${paper.roomType}" exists.`
      );
      return;
    }
    // Pack sections to a size several rooms can host, not just the single
    // biggest one — otherwise every shared class fights for one hall.
    const packCap = caps.length >= 2 ? Math.max(caps[1], Math.ceil(cap / 2)) : cap;

    // split any single claim bigger than the biggest room into parts
    const units: Claim[] = [];
    claims.forEach((cl) => {
      if (cl.attendees !== null && cl.attendees > cap) {
        const parts = Math.ceil(cl.attendees / cap);
        for (let i = 0; i < parts; i++) {
          units.push({
            ...cl,
            attendees: Math.ceil(cl.attendees / parts),
            part: String.fromCharCode(65 + i),
          });
        }
        warnings.push(
          `${paper.name}: ${cl.major} (${cl.attendees} students) exceeds the largest room (${cap}) — split into ${parts} parts.`
        );
      } else {
        units.push(cl);
      }
    });

    // first-fit decreasing bin packing (an oversize single claim still gets
    // its own bin and will simply need one of the biggest rooms)
    units.sort((a, b) => (b.attendees ?? 0) - (a.attendees ?? 0));
    const bins: { size: number; claims: Claim[] }[] = [];
    units.forEach((u) => {
      const need = u.attendees ?? 0;
      const bin = bins.find((b) => b.size + need <= packCap);
      if (bin) {
        bin.size += need;
        bin.claims.push(u);
      } else {
        bins.push({ size: need, claims: [u] });
      }
    });

    bins.forEach((bin, i) => {
      const known = bin.claims.filter((c) => c.attendees !== null);
      sections.push({
        id: `${paperKey}#${i + 1}`,
        label: bins.length > 1 ? `${paper.name} · Sec ${i + 1}` : paper.name,
        paper: paper.name,
        department: paper.department,
        semester: paper.semester,
        sessionsPerWeek: paper.sessionsPerWeek,
        periodsPerSession: paper.periodsPerSession,
        roomType: paper.roomType,
        size: known.length > 0 ? known.reduce((s, c) => s + (c.attendees as number), 0) : null,
        claims: bin.claims,
      });
    });
  });

  /* --- solver environment (days, rooms, department availability) --- */
  const input = buildEnvironment(sections, data, grid, general);

  const deptsInUse = new Set(sections.map((s) => normName(s.department)));
  deptsInUse.forEach((dept) => {
    if (data.teachers.some((t) => normName(t.department) === dept)) return;
    warnings.push(
      `Department "${sections.find((s) => normName(s.department) === dept)!.department}" has no teachers — its concurrency is not limited in this draft.`
    );
  });

  return { sections, input, warnings, semestersPlanned };
}

// The non-section half of a SolveInput. The editor calls this directly with
// the sections stored inside a saved draft, so live clash checks use exactly
// the same rules as the solver did.
export function buildEnvironment(
  sections: Section[],
  data: Datasets,
  grid: TimeGrid,
  general: GeneralSettings
): SolveInput {
  const days = grid.days
    .filter((d) => d.enabled)
    .map((d) => ({
      day: d.name,
      periods: Array.from({ length: d.periods }, (_, i) => i + 1).filter(
        (p) => !d.breakPeriods.includes(p)
      ),
    }));

  const deptAvailability: Record<string, Record<string, number>> = {};
  const deptsInUse = new Set(sections.map((s) => normName(s.department)));
  deptsInUse.forEach((dept) => {
    const teachers = data.teachers.filter((t) => normName(t.department) === dept);
    const perDay: Record<string, number> = {};
    days.forEach(({ day }) => {
      perDay[day] =
        teachers.length === 0
          ? Number.MAX_SAFE_INTEGER // no teacher data: don't block the solver, feasibility already warns
          : teachers.filter((t) => normName(t.offDay) !== normName(day)).length;
    });
    deptAvailability[dept] = perDay;
  });

  return {
    sections,
    rooms: data.rooms,
    days,
    deptAvailability,
    onePaperSessionPerDay: general.onePaperSessionPerDay,
  };
}

/* ---------- Clash logic (also reused by the future editor) ---------- */

// Two sections clash when a student could attend both: they share a cohort
// (semester+major) via components of DIFFERENT kinds. Two options of the SAME
// component never clash (a student picks one), and two parts of a split claim
// hold different students.
export function sectionsClash(a: Section, b: Section): boolean {
  for (const ca of a.claims) {
    for (const cb of b.claims) {
      if (ca.semester !== cb.semester) continue;
      if (normName(ca.major) !== normName(cb.major)) continue;
      if (normName(ca.component) !== normName(cb.component)) return true;
      // same component: different options → disjoint students; same option
      // can only co-occur as split parts → also disjoint
    }
  }
  return false;
}

export function buildClashSets(sections: Section[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  sections.forEach((s) => map.set(s.id, new Set()));
  for (let i = 0; i < sections.length; i++) {
    for (let j = i + 1; j < sections.length; j++) {
      if (sectionsClash(sections[i], sections[j])) {
        map.get(sections[i].id)!.add(sections[j].id);
        map.get(sections[j].id)!.add(sections[i].id);
      }
    }
  }
  return map;
}
