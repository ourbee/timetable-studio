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
  normName,
} from "@/lib/model/types";
import { headcounts, paperFinder } from "@/lib/model/lookup";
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

  const students = headcounts(data.enrolment);

  /* --- collect claims per paper --- */
  const findPapers = paperFinder(data.papers);

  const claimsByPaper = new Map<string, Claim[]>();
  data.combinations.forEach((c) => {
    if (!semestersPlanned.includes(c.semester)) return;
    const majors = normName(c.major) === "all" ? cohortsBySem.get(c.semester) ?? [] : [c.major];
    c.options.forEach((subject) => {
      const papers = findPapers(subject, c.component, c.semester);
      if (papers.length === 0) {
        warnings.push(`Skipped: no paper for ${subject} as ${c.component} (Sem ${c.semester}).`);
        return;
      }
      // the option's students attend every paper it runs
      papers.forEach((paper) => {
        const key = normName(paper.name);
        const list = claimsByPaper.get(key) ?? [];
        majors.forEach((major) =>
          list.push({
            semester: c.semester,
            major,
            component: c.component,
            option: subject,
            attendees: students.attendees(c, major, subject),
          })
        );
        claimsByPaper.set(key, list);
      });
    });
  });

  // a paper nobody's combination asks for is never scheduled — say so
  data.papers.forEach((p) => {
    if (semestersPlanned.includes(p.semester) && !claimsByPaper.has(normName(p.name)))
      warnings.push(`Not scheduled: no combination in Sem ${p.semester} uses "${p.name}".`);
  });

  /* --- pack claims into sections (first-fit decreasing) --- */
  type Draft = {
    paper: Datasets["papers"][number];
    units: Claim[];
    biggest: number; // largest single claim: sections cannot go below this
    packCap: number;
    bins: { size: number; claims: Claim[] }[];
  };
  const drafts: Draft[] = [];

  claimsByPaper.forEach((claims, paperKey) => {
    const paper = data.papers.find((p) => normName(p.name) === paperKey)!;
    const pool = paper.roomType
      ? data.rooms.filter((r) => normName(r.type) === normName(paper.roomType))
      : data.rooms;
    const caps = pool.map((r) => r.capacity).sort((a, b) => b - a);
    const cap = caps[0] ?? 0;
    if (cap === 0) {
      warnings.push(
        paper.roomType
          ? `Skipped "${paper.name}": no room of type "${paper.roomType}" exists.`
          : `Skipped "${paper.name}": the Rooms sheet is empty.`
      );
      return;
    }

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
    units.sort((a, b) => (b.attendees ?? 0) - (a.attendees ?? 0));

    // Start generously merged; relieveBigRooms() opens parallel sections
    // wherever that would leave too many classes fighting for too few halls.
    const packCap = caps.length >= 2 ? Math.max(caps[1], Math.ceil(cap / 2)) : cap;
    drafts.push({
      paper,
      units,
      biggest: units[0]?.attendees ?? 0,
      packCap,
      bins: pack(units, packCap),
    });
  });

  relieveBigRooms(drafts, data, grid);

  const sections: Section[] = [];
  drafts.forEach(({ paper, bins }) => {
    bins.forEach((bin, i) => {
      const known = bin.claims.filter((c) => c.attendees !== null);
      sections.push({
        id: `${normName(paper.name)}#${i + 1}`,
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

/* ---------- Section sizes vs the rooms that exist ---------- */

// first-fit decreasing (an oversize single claim still gets its own bin and
// will simply need one of the biggest rooms)
function pack(units: Claim[], packCap: number) {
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
  return bins;
}

export function weeklyTeachingPeriods(grid: TimeGrid): number {
  return grid.days
    .filter((d) => d.enabled)
    .reduce(
      (s, d) => s + d.periods - d.breakPeriods.filter((p) => p >= 1 && p <= d.periods).length,
      0
    );
}

export type RoomPressure = {
  roomType: string; // "" = counting every room
  over: number; // classes with MORE students than this…
  rooms: string[]; // …fit only these rooms
  needed: number; // periods per week those classes need
  available: number; // periods per week those rooms offer
};

type RoomNeed = { size: number; roomType: string; periods: number };

/** For every room size: do the classes too big for it fit the rooms above it? */
export function roomPressure(
  needs: RoomNeed[],
  rooms: Datasets["rooms"],
  weeklyPeriods: number
): RoomPressure[] {
  const out: RoomPressure[] = [];
  const types = new Set(["", ...needs.map((n) => normName(n.roomType))]);
  types.forEach((type) => {
    const pool = rooms.filter((r) => !type || normName(r.type) === type);
    const asking = needs.filter((n) => !type || normName(n.roomType) === type);
    const levels = [0, ...new Set(pool.map((r) => r.capacity))].sort((a, b) => b - a);
    levels.forEach((over) => {
      const fits = pool.filter((r) => r.capacity > over);
      if (fits.length === 0) return;
      out.push({
        roomType: type && (pool[0]?.type ?? type),
        over,
        rooms: fits.map((r) => r.room),
        // unknown sizes (0) still need a room of some kind
        needed: asking
          .filter((n) => over === 0 || n.size > over)
          .reduce((s, n) => s + n.periods, 0),
        available: fits.length * weeklyPeriods,
      });
    });
  });
  return out;
}

// Merging saves teachers but creates big classes, and a college usually has
// very few big halls. While the classes that need the big rooms ask for more
// than those rooms can comfortably give, re-pack one shared paper into smaller
// parallel sections — always in the department with the most teaching time to
// spare, and never beyond what its teachers can carry.
const COMFORTABLE = 0.8;

function relieveBigRooms(
  drafts: {
    paper: Datasets["papers"][number];
    units: Claim[];
    biggest: number;
    packCap: number;
    bins: { size: number; claims: Claim[] }[];
  }[],
  data: Datasets,
  grid: TimeGrid
) {
  const weekly = weeklyTeachingPeriods(grid);
  const load = new Map<string, number>(); // department → classes per week
  drafts.forEach((d) => {
    const dept = normName(d.paper.department);
    load.set(dept, (load.get(dept) ?? 0) + d.bins.length * d.paper.sessionsPerWeek);
  });
  const ceiling = (dept: string) => {
    const own = data.teachers.filter((t) => normName(t.department) === dept);
    return own.length === 0 ? Infinity : own.reduce((s, t) => s + t.maxPerWeek, 0);
  };
  const spare = (dept: string) => ceiling(dept) - (load.get(dept) ?? 0);

  for (;;) {
    const needs = drafts.flatMap((d) =>
      d.bins.map((b) => ({
        size: b.size,
        roomType: d.paper.roomType,
        periods: d.paper.sessionsPerWeek * d.paper.periodsPerSession,
      }))
    );
    const tight = roomPressure(needs, data.rooms, weekly).filter(
      (p) => p.over > 0 && p.needed > p.available * COMFORTABLE
    );

    let best: { d: (typeof drafts)[number]; cap: number; bins: typeof drafts[number]["bins"]; left: number } | null = null;
    for (const p of tight) {
      for (const d of drafts) {
        if (p.roomType && normName(d.paper.roomType) !== normName(p.roomType)) continue;
        if (d.packCap <= p.over || d.biggest > p.over) continue;
        if (!d.bins.some((b) => b.size > p.over)) continue;
        const bins = pack(d.units, p.over);
        const extra = (bins.length - d.bins.length) * d.paper.sessionsPerWeek;
        const left = spare(normName(d.paper.department)) - extra;
        if (left < 0) continue;
        if (!best || left > best.left) best = { d, cap: p.over, bins, left };
      }
      if (best) break; // settle the biggest rooms first
    }
    if (!best) return;
    const dept = normName(best.d.paper.department);
    load.set(
      dept,
      (load.get(dept) ?? 0) + (best.bins.length - best.d.bins.length) * best.d.paper.sessionsPerWeek
    );
    best.d.packCap = best.cap;
    best.d.bins = best.bins;
  }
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

// Two sections clash when a student could attend both, i.e. they share a
// cohort (semester + major) and either
//   - serve components of DIFFERENT kinds, or
//   - are DIFFERENT PAPERS of the same option (Major paper 1 and paper 2).
// Different options of one component never clash (a student picks one), and
// neither do parallel sections of one paper (they hold different students).
export function sectionsClash(a: Section, b: Section): boolean {
  for (const ca of a.claims) {
    for (const cb of b.claims) {
      if (ca.semester !== cb.semester) continue;
      if (normName(ca.major) !== normName(cb.major)) continue;
      if (normName(ca.component) !== normName(cb.component)) return true;
      if (
        normName(ca.option) === normName(cb.option) &&
        normName(a.paper) !== normName(b.paper)
      )
        return true;
    }
  }
  return false;
}

// The editor asks for these on every hover and click, so remember them for as
// long as the same section list is in use.
const clashCache = new WeakMap<Section[], Map<string, Set<string>>>();

export function buildClashSets(sections: Section[]): Map<string, Set<string>> {
  const cached = clashCache.get(sections);
  if (cached) return cached;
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
  clashCache.set(sections, map);
  return map;
}
