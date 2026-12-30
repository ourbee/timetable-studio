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
import { breaksOn, teachingDays } from "@/lib/model/breaks";
import { headcounts, paperFinder, rowMajors, wholeStudents } from "@/lib/model/lookup";
import { isAway, maxInRow, namedFor, planningData, roomOpenTo, teachesDepartment, teachesPaper } from "@/lib/model/staffing";
import { extraSections } from "@/lib/model/extras";
import { covers, parseTimes } from "@/lib/model/times";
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

  /* --- who attends what --- */
  const majorsOf = rowMajors(data.combinations);
  const students = headcounts(data.enrolment);

  /* --- collect claims per paper --- */
  const findPapers = paperFinder(data.papers);

  const claimsByPaper = new Map<string, Claim[]>();
  data.combinations.forEach((c) => {
    if (!semestersPlanned.includes(c.semester)) return;
    const majors = majorsOf(c);
    if (majors.length === 0) return;
    c.options.forEach((subject) => {
      const { papers, missing } = findPapers(subject, c.component, c.semester);
      missing.forEach((m) =>
        warnings.push(`Skipped: no paper for ${m} as ${c.component} (Sem ${c.semester}).`)
      );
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
    const pool = data.rooms.filter(
      (r) =>
        (!paper.roomType || normName(r.type) === normName(paper.roomType)) &&
        roomOpenTo(r, paper.department)
    );
    const caps = pool.map((r) => r.capacity).sort((a, b) => b - a);
    const largest = caps[0] ?? 0;
    if (largest === 0) {
      warnings.push(
        paper.roomType
          ? `Skipped "${paper.name}": ${paper.department} has no room of type "${paper.roomType}" to use.`
          : `Skipped "${paper.name}": ${paper.department} has no room to use.`
      );
      return;
    }

    // split any single claim that is too big for the room, or for the paper's
    // own limit (a lab batch), into parts
    const cap = paper.maxGroup ? Math.min(largest, paper.maxGroup) : largest;
    if (paper.maxGroup && claims.some((c) => c.attendees === null))
      warnings.push(
        `${paper.name}: groups of at most ${paper.maxGroup} need student numbers. Add them on the Enrolment sheet, or it runs as one class.`
      );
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
        if (cl.attendees > largest)
          warnings.push(
            `${paper.name}: ${cl.major} (${wholeStudents(cl.attendees)} students) exceeds the largest room (${largest}) — split into ${parts} parts.`
          );
      } else {
        units.push(cl);
      }
    });
    units.sort((a, b) => (b.attendees ?? 0) - (a.attendees ?? 0));

    // Start generously merged; relieveBigRooms() opens parallel sections
    // wherever that would leave too many classes fighting for too few halls.
    const packCap = Math.min(cap, caps.length >= 2 ? Math.max(caps[1], Math.ceil(largest / 2)) : largest);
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
    const fixed = parseTimes(paper.fixedTimes).times.flatMap((t) =>
      t.period === null ? [] : [{ day: t.day, period: t.period }]
    );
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
        size: known.length > 0 ? wholeStudents(known.reduce((s, c) => s + (c.attendees as number), 0)) : null,
        claims: bin.claims,
        together: paper.sameTime ? normName(paper.sameTime) : undefined,
        fixed: fixed.length > 0 ? fixed.slice(0, paper.sessionsPerWeek) : undefined,
      });
    });
  });
  warnings.push(...checkTogether(sections));

  const extra = extraSections(sections, general.extraClasses ?? [], data, semestersPlanned);
  sections.push(...extra.sections);
  warnings.push(...extra.warnings);

  /* --- solver environment (days, rooms, department availability) --- */
  const input = buildEnvironment(sections, data, grid, general);

  new Set(sections.map((s) => s.department)).forEach((dept) => {
    if (data.teachers.some((t) => namedFor(t, dept))) return;
    warnings.push(`Department "${dept}" has no teachers, so nothing limits how many of its classes run at once.`);
  });
  sections.forEach((s) => {
    if (!s.extra && input.staff.eligible[s.id] && !someoneListed(data, s))
      warnings.push(`No teacher's list of papers includes "${s.paper}", so any ${s.department} teacher is assumed.`);
  });

  return { sections, input, warnings, semestersPlanned };
}

// Classes that are to meet at the same time must be able to: equally many a
// week, and no student in two of them. Otherwise the label is dropped.
function checkTogether(sections: Section[]): string[] {
  const warnings: string[] = [];
  const groups = new Map<string, Section[]>();
  sections.forEach((s) => {
    if (s.together) groups.set(s.together, [...(groups.get(s.together) ?? []), s]);
  });
  groups.forEach((group, label) => {
    const [first] = group;
    const uneven = group.find(
      (s) => s.sessionsPerWeek !== first.sessionsPerWeek || s.periodsPerSession !== first.periodsPerSession
    );
    let why = uneven && `"${first.paper}" and "${uneven.paper}" do not have the same number and length of classes`;
    for (let i = 0; !why && i < group.length; i++)
      for (let j = i + 1; !why && j < group.length; j++)
        if (sectionsClash(group[i], group[j]))
          why = `some students take both "${group[i].paper}" and "${group[j].paper}"`;
    if (!why && group.length > 1) return;
    group.forEach((s) => (s.together = undefined));
    if (why) warnings.push(`Same-time group "${label}" is ignored: ${why}.`);
  });
  return warnings;
}

/* ---------- Section sizes vs the rooms that exist ---------- */

// first-fit decreasing (an oversize single claim still gets its own bin and
// will simply need one of the biggest rooms)
function pack(units: Claim[], packCap: number) {
  const bins: { size: number; claims: Claim[] }[] = [];
  units.forEach((u) => {
    const need = u.attendees ?? 0;
    const bin = bins.find((b) => wholeStudents(b.size + need) <= packCap);
    if (bin) {
      bin.size += need;
      bin.claims.push(u);
    } else {
      bins.push({ size: need, claims: [u] });
    }
  });
  return bins;
}

export type RoomPressure = {
  roomType: string; // "" = counting every room
  over: number; // classes with MORE students than this…
  rooms: string[]; // …fit only these rooms
  needed: number; // periods per week those classes need
  available: number; // periods per week those rooms offer
};

/** Periods a week in which a room can be used. */
export function openPeriods(room: Datasets["rooms"][number], grid: TimeGrid): number {
  const { times } = parseTimes(room.unavailable);
  return teachingDays(grid, null).reduce(
    (s, d) => s + d.periods.filter((p) => !covers(times, d.day, p)).length,
    0
  );
}

type RoomNeed = { size: number; roomType: string; periods: number };

/** For every room size: do the classes too big for it fit the rooms above it? */
export function roomPressure(
  needs: RoomNeed[],
  rooms: Datasets["rooms"],
  grid: TimeGrid
): RoomPressure[] {
  const open = new Map(rooms.map((r) => [r, openPeriods(r, grid)]));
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
        available: fits.reduce((s, r) => s + open.get(r)!, 0),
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
  const load = new Map<string, number>(); // department → classes per week
  drafts.forEach((d) => {
    const dept = normName(d.paper.department);
    load.set(dept, (load.get(dept) ?? 0) + d.bins.length * d.paper.sessionsPerWeek);
  });
  const ceiling = (dept: string) => {
    const own = data.teachers.filter((t) => namedFor(t, dept));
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
    const tight = roomPressure(needs, data.rooms, grid).filter(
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
  allData: Datasets,
  grid: TimeGrid,
  general: GeneralSettings,
  initials: Record<string, string> = {} // teachers already allotted, as in AssignmentsDoc
): SolveInput {
  const data = planningData(allData, general);
  const days = teachingDays(grid, null);
  const breaks: SolveInput["breaks"] = {};
  new Set(sections.map((s) => s.semester)).forEach((semester) => {
    breaks[semester] = Object.fromEntries(
      grid.days.filter((d) => d.enabled).map((d) => [d.name, breaksOn(grid, d, semester)])
    );
  });

  const teachers = data.teachers.map((t) => {
    const away = isAway(t);
    return {
      initials: t.initials,
      away: new Set(
        days.flatMap(({ day, periods }) => periods.filter((p) => away(day, p)).map((p) => `${day}|${p}`))
      ),
      maxPerDay: t.maxPerDay ?? 0,
      maxPerWeek: t.maxPerWeek,
      maxInRow: maxInRow(t, general),
    };
  });
  const eligible: SolveInput["staff"]["eligible"] = {};
  sections.forEach((s) => {
    // no teacher data: don't block the solver, the feasibility check already warns
    if (!data.teachers.some((t) => namedFor(t, s.department))) return;
    const listed = !s.extra && someoneListed(data, s); // anyone in the department may take an extra
    eligible[s.id] = data.teachers.flatMap((t, i) =>
      teachesDepartment(t, s.department) && (!listed || teachesPaper(t, s.paper, subjectOf(data, s))) ? [i] : []
    );
  });

  const indexOf = new Map(data.teachers.map((t, i) => [normName(t.initials), i]));
  const allotted: SolveInput["staff"]["allotted"] = {};
  Object.entries(initials).forEach(([key, text]) => {
    // initials nobody has are reported on the Teachers page
    const who = new Set(text.split(",").flatMap((x) => indexOf.get(normName(x)) ?? []));
    if (who.size > 0) allotted[key] = [...who];
  });

  return {
    sections,
    rooms: data.rooms,
    days,
    breaks,
    staff: { teachers, eligible, allotted },
    onePaperSessionPerDay: general.onePaperSessionPerDay,
    avoidLongGaps: general.avoidLongGaps ?? true,
  };
}

const subjectOf = (data: Datasets, s: Section): string =>
  data.papers.find((p) => normName(p.name) === normName(s.paper))?.subject ?? "";

/** Does any teacher of the department take this paper, going by their lists? */
const someoneListed = (data: Datasets, s: Section): boolean =>
  data.teachers.some(
    (t) => teachesDepartment(t, s.department) && teachesPaper(t, s.paper, subjectOf(data, s))
  );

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
