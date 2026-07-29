/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The feasibility checker: plain arithmetic that answers, BEFORE any solving,
// "can a timetable exist at all — and if not, exactly why?"
//
// Key modelling notes:
//  - Demand is computed as a RANGE. Lower bound: every paper runs as one
//    merged class shared by all cohorts that need it (split only when no room
//    is big enough). Upper bound: every cohort gets its own separate class.
//    Reality will sit in between, chosen during section planning (Stage 5).
//  - Departments are the unit of supply (the master timetable allocates slots
//    to departments; they assign teachers internally). A department's CAS
//    floor is the sum of its teachers' CAS minimum weekly classes.
//  - Reserve classes follow the agreed three-step policy:
//      1. cover every department's CAS shortfall first,
//      2. share the remaining free grid capacity in proportion to faculty
//         strength,
//      3. give any final leftovers only to departments that can realistically
//         staff them (headroom below their weekly ceiling).

import {
  Datasets,
  GeneralSettings,
  TimeGrid,
  baseComponent,
  normName,
} from "./types";

/* ---------- Report shapes ---------- */

export type Verdict = "ok" | "warning" | "error";

export type SlotSummary = {
  days: { day: string; teachingPeriods: number }[];
  weeklySlots: number; // teaching slots per week (one room)
  roomCount: number;
  roomSlots: number; // weeklySlots × rooms = absolute ceiling on sessions
};

export type CohortLoad = {
  semester: number;
  major: string;
  strength: number | null;
  weeklySessions: number;
  weeklySlots: number;
  verdict: Verdict;
  problems: string[];
};

export type DeptReport = {
  department: string;
  teacherCount: number;
  casFloor: number;
  ceiling: number;
  demandMin: number;
  demandMax: number;
  supplyBound: number; // off-day-aware upper bound on weekly classes
  verdict: Verdict;
  messages: string[];
};

export type ReserveRow = {
  department: string;
  teacherCount: number;
  casFloor: number;
  demandMin: number;
  shortfall: number; // step 1: reserves required to reach the CAS floor
  proportionalExtra: number; // step 2
  finalExtra: number; // step 3
  total: number;
  cappedBy: string | null;
};

export type SplitNote = {
  paper: string;
  attendees: number;
  largestRoom: number;
  sections: number;
  detail: string;
};

export type Note = { severity: Verdict; message: string };

export type FeasibilityReport = {
  generatedAt: string;
  slots: SlotSummary;
  semestersChecked: number[];
  semestersIgnored: number[];
  cohorts: CohortLoad[];
  departments: DeptReport[];
  reserves: ReserveRow[];
  reserveLeftover: number;
  splits: SplitNote[];
  notes: Note[];
  verdict: Verdict;
};

/* ---------- Internal helpers ---------- */

type PaperDemand = {
  paperName: string;
  department: string;
  sessionsPerWeek: number;
  roomType: string;
  // one entry per (cohort, component) that needs this paper
  claims: { semester: number; major: string; component: string; attendees: number | null }[];
};

function teachingPeriods(grid: TimeGrid) {
  return grid.days
    .filter((d) => d.enabled)
    .map((d) => ({
      day: d.name,
      teachingPeriods: Math.max(
        0,
        d.periods - d.breakPeriods.filter((p) => p >= 1 && p <= d.periods).length
      ),
    }));
}

function largestRoomFor(rooms: Datasets["rooms"], roomType: string): number {
  // Blank room type = any room will do; a named type restricts the pool.
  const pool = roomType
    ? rooms.filter((r) => normName(r.type) === normName(roomType))
    : rooms;
  return pool.reduce((m, r) => Math.max(m, r.capacity), 0);
}

/* ---------- The checker ---------- */

export function computeFeasibility(
  data: Datasets,
  grid: TimeGrid,
  general: GeneralSettings
): FeasibilityReport {
  const notes: Note[] = [];
  const note = (severity: Verdict, message: string) => notes.push({ severity, message });

  /* --- The week --- */
  const dayList = teachingPeriods(grid);
  const weeklySlots = dayList.reduce((s, d) => s + d.teachingPeriods, 0);
  const slots: SlotSummary = {
    days: dayList,
    weeklySlots,
    roomCount: data.rooms.length,
    roomSlots: weeklySlots * data.rooms.length,
  };

  /* --- Which semesters can actually be checked --- */
  const semestersWithData = new Set(data.combinations.map((c) => c.semester));
  const semestersChecked = general.semestersRunning.filter((s) => semestersWithData.has(s));
  const semestersIgnored = general.semestersRunning.filter((s) => !semestersWithData.has(s));
  if (semestersIgnored.length > 0) {
    note(
      "warning",
      `Semester(s) ${semestersIgnored.join(", ")} are marked as running but have no combination data yet — ` +
        "they are left out of every calculation below. Department demand (and CAS coverage) will look lower than reality until their data is added."
    );
  }

  /* --- Cohorts, strengths and option headcounts --- */
  const totals = new Map<string, number>(); // "sem|major" → strength
  data.enrolment.forEach((e) => {
    if (!e.component && !e.option) totals.set(`${e.semester}|${normName(e.major)}`, e.students);
  });
  const optionCounts = new Map<string, number>(); // "sem|major|component|option"
  data.enrolment.forEach((e) => {
    if (e.component && e.option)
      optionCounts.set(
        `${e.semester}|${normName(e.major)}|${normName(e.component)}|${normName(e.option)}`,
        e.students
      );
  });

  const cohortsBySem = new Map<number, string[]>();
  data.combinations.forEach((c) => {
    if (!semestersChecked.includes(c.semester) || normName(c.major) === "all") return;
    const list = cohortsBySem.get(c.semester) ?? [];
    if (!list.some((m) => normName(m) === normName(c.major))) list.push(c.major);
    cohortsBySem.set(c.semester, list);
  });

  /* --- Build per-paper demand from the combination structure --- */
  const paperIndex = new Map<string, Datasets["papers"][number]>();
  data.papers.forEach((p) =>
    paperIndex.set(`${normName(p.subject || p.department)}|${baseComponent(p.component)}|${p.semester}`, p)
  );

  const demands = new Map<string, PaperDemand>();
  const missingPapers = new Set<string>();

  function attendeesFor(
    semester: number, major: string, component: string, option: string, optionCount: number
  ): number | null {
    const strength = totals.get(`${semester}|${normName(major)}`);
    if (strength === undefined) return null;
    if (optionCount <= 1) return strength;
    const known = optionCounts.get(
      `${semester}|${normName(major)}|${normName(component)}|${normName(option)}`
    );
    return known ?? Math.ceil(strength / optionCount); // even-split estimate
  }

  data.combinations.forEach((c) => {
    if (!semestersChecked.includes(c.semester)) return;
    const majors =
      normName(c.major) === "all" ? cohortsBySem.get(c.semester) ?? [] : [c.major];
    c.options.forEach((subject) => {
      const paper = paperIndex.get(`${normName(subject)}|${baseComponent(c.component)}|${c.semester}`);
      if (!paper) {
        missingPapers.add(`${subject} as ${c.component} (Sem ${c.semester})`);
        return;
      }
      const key = normName(paper.name);
      const d = demands.get(key) ?? {
        paperName: paper.name,
        department: paper.department,
        sessionsPerWeek: paper.sessionsPerWeek,
        roomType: paper.roomType,
        claims: [],
      };
      majors.forEach((major) => {
        d.claims.push({
          semester: c.semester,
          major,
          component: c.component,
          attendees: attendeesFor(c.semester, major, c.component, subject, c.options.length),
        });
      });
      demands.set(key, d);
    });
  });

  missingPapers.forEach((m) =>
    note("error", `No paper exists for ${m} — the Papers sheet must cover it before a timetable can include it.`)
  );

  /* --- Splits + per-paper session range --- */
  const splits: SplitNote[] = [];
  const perDept = new Map<string, { min: number; max: number }>();
  let unknownAttendees = false;

  demands.forEach((d) => {
    const cap = largestRoomFor(data.rooms, d.roomType);
    if (cap === 0) {
      note(
        "error",
        `Paper "${d.paperName}" needs a room of type "${d.roomType}", but no such room exists.`
      );
      return;
    }
    const known = d.claims.filter((c) => c.attendees !== null);
    if (known.length < d.claims.length) unknownAttendees = true;
    const totalAttendees = known.reduce((s, c) => s + (c.attendees as number), 0);

    const mergedSections = Math.max(1, Math.ceil(totalAttendees / cap));
    const min = d.sessionsPerWeek * mergedSections;
    const max = d.claims.reduce(
      (s, c) => s + d.sessionsPerWeek * Math.max(1, Math.ceil((c.attendees ?? 1) / cap)),
      0
    );

    if (mergedSections > 1) {
      splits.push({
        paper: d.paperName,
        attendees: totalAttendees,
        largestRoom: cap,
        sections: mergedSections,
        detail:
          `${d.paperName}: about ${totalAttendees} students across ${d.claims.length} cohort-group(s); ` +
          `largest usable room seats ${cap}, so at least ${mergedSections} parallel sections are needed ` +
          `(${d.sessionsPerWeek} sessions/week each).`,
      });
    }

    const cur = perDept.get(normName(d.department)) ?? { min: 0, max: 0 };
    cur.min += min;
    cur.max += max;
    perDept.set(normName(d.department), cur);
  });

  if (unknownAttendees) {
    note(
      "warning",
      "Some cohorts have no TOTAL enrolment row, so their class sizes are unknown — room-split and demand figures treat them as one section. Add enrolment totals for accurate numbers."
    );
  }

  /* --- Cohort (student) weekly load --- */
  const cohorts: CohortLoad[] = [];
  const enabledDayCount = dayList.filter((d) => d.teachingPeriods > 0).length;

  semestersChecked.forEach((sem) => {
    (cohortsBySem.get(sem) ?? []).forEach((major) => {
      const problems: string[] = [];
      let weekly = 0;
      data.combinations.forEach((c) => {
        if (c.semester !== sem) return;
        if (normName(c.major) !== normName(major) && normName(c.major) !== "all") return;
        // A student attends one option; options can differ in weekly sessions,
        // so take the heaviest option to be safe.
        let per = 0;
        c.options.forEach((subject) => {
          const p = paperIndex.get(`${normName(subject)}|${baseComponent(c.component)}|${c.semester}`);
          if (p) {
            per = Math.max(per, p.sessionsPerWeek);
            if (general.onePaperSessionPerDay && p.sessionsPerWeek > enabledDayCount) {
              problems.push(
                `"${p.name}" needs ${p.sessionsPerWeek} sessions/week but only ${enabledDayCount} working days exist — impossible while "one session of a paper per day" is on.`
              );
            }
          }
        });
        weekly += per;
      });

      let verdict: Verdict = "ok";
      if (weekly > weeklySlots) {
        verdict = "error";
        problems.unshift(
          `Students must attend ${weekly} classes/week but the grid only has ${weeklySlots} slots. This cohort's bundle cannot fit — reduce sessions or extend the grid.`
        );
      } else if (weekly > weeklySlots * 0.9) {
        verdict = "warning";
        problems.unshift(
          `Students attend ${weekly} of ${weeklySlots} weekly slots (over 90% full) — the solver will have very little room to manoeuvre.`
        );
      }
      if (problems.length > 0 && verdict === "ok") verdict = "error";

      cohorts.push({
        semester: sem,
        major,
        strength: totals.get(`${sem}|${normName(major)}`) ?? null,
        weeklySessions: weekly,
        weeklySlots,
        verdict,
        problems,
      });
    });
  });

  /* --- Departments: CAS floors vs demand --- */
  const deptNames = new Map<string, string>(); // norm → display
  data.teachers.forEach((t) => deptNames.set(normName(t.department), t.department));
  demands.forEach((d) => {
    if (!deptNames.has(normName(d.department))) deptNames.set(normName(d.department), d.department);
  });

  const departments: DeptReport[] = [];
  deptNames.forEach((display, key) => {
    const teachers = data.teachers.filter((t) => normName(t.department) === key);
    const casFloor = teachers.reduce((s, t) => s + t.casMinPerWeek, 0);
    const ceiling = teachers.reduce((s, t) => s + t.maxPerWeek, 0);
    const demand = perDept.get(key) ?? { min: 0, max: 0 };

    // Off-day-aware bound: on each day the department can run at most
    // (teachers not on off-day) parallel classes in each period.
    const supplyBound = Math.min(
      ceiling || Infinity,
      dayList.reduce((s, d) => {
        const available = teachers.filter((t) => normName(t.offDay) !== normName(d.day)).length;
        return s + d.teachingPeriods * available;
      }, 0)
    );

    const messages: string[] = [];
    let verdict: Verdict = "ok";

    if (teachers.length === 0) {
      verdict = "error";
      messages.push(`No teachers are recorded for ${display}, yet its papers demand ${demand.min}–${demand.max} classes/week.`);
    } else {
      if (demand.min > ceiling) {
        verdict = "error";
        messages.push(
          `Even with every shared class merged, ${display} must teach ${demand.min} classes/week, but its ${teachers.length} teacher(s) can supply at most ${ceiling}. Add teachers or reduce sessions.`
        );
      } else if (demand.max > ceiling) {
        verdict = "warning";
        messages.push(
          `If every cohort gets a separate class, ${display} needs ${demand.max}/week — above its ceiling of ${ceiling}. Shared classes must be merged for this department.`
        );
      }
      if (demand.min > supplyBound && supplyBound < ceiling) {
        verdict = "error";
        messages.push(
          `Off-days shrink ${display}'s usable capacity to ${supplyBound} classes/week — below its demand of ${demand.min}.`
        );
      }
      if (casFloor > demand.max) {
        if (verdict === "ok") verdict = "warning";
        messages.push(
          `CAS shortfall: teachers need ${casFloor} classes/week in total, but the curriculum only generates ${demand.min}–${demand.max}. Reserve classes are proposed below.`
        );
      }
    }

    departments.push({
      department: display,
      teacherCount: teachers.length,
      casFloor,
      ceiling,
      demandMin: demand.min,
      demandMax: demand.max,
      supplyBound: Number.isFinite(supplyBound) ? supplyBound : 0,
      verdict,
      messages,
    });
  });
  departments.sort((a, b) => a.department.localeCompare(b.department));

  /* --- Reserve-class proposal (the agreed three-step policy) --- */
  const totalDemandMin = departments.reduce((s, d) => s + d.demandMin, 0);
  const reserves: ReserveRow[] = departments
    .filter((d) => d.teacherCount > 0)
    .map((d) => ({
      department: d.department,
      teacherCount: d.teacherCount,
      casFloor: d.casFloor,
      demandMin: d.demandMin,
      shortfall: Math.max(0, d.casFloor - d.demandMin),
      proportionalExtra: 0,
      finalExtra: 0,
      total: 0,
      cappedBy: null,
    }));

  const requiredReserves = reserves.reduce((s, r) => s + r.shortfall, 0);
  let leftover = Math.max(0, slots.roomSlots - totalDemandMin - requiredReserves);

  // Step 2: share leftover in proportion to faculty strength (capped by what
  // each department can still take: ceiling and off-day bound).
  const headroom = (r: ReserveRow) => {
    const dept = departments.find((d) => d.department === r.department)!;
    const already = r.demandMin + r.shortfall + r.proportionalExtra + r.finalExtra;
    return Math.max(0, Math.min(dept.ceiling, dept.supplyBound) - already);
  };
  const totalTeachers = reserves.reduce((s, r) => s + r.teacherCount, 0);
  if (totalTeachers > 0 && leftover > 0) {
    reserves.forEach((r) => {
      const share = Math.floor((leftover * r.teacherCount) / totalTeachers);
      const grant = Math.min(share, headroom(r));
      r.proportionalExtra = grant;
      if (grant < share) r.cappedBy = "teacher weekly maximums";
    });
    leftover -= reserves.reduce((s, r) => s + r.proportionalExtra, 0);
  }

  // Step 3: leftovers only where realistically staffable (most headroom first).
  let guard = 0;
  while (leftover > 0 && guard < 10000) {
    const candidates = reserves.filter((r) => headroom(r) > 0);
    if (candidates.length === 0) break;
    candidates.sort((a, b) => headroom(b) - headroom(a));
    candidates[0].finalExtra += 1;
    leftover -= 1;
    guard += 1;
  }
  reserves.forEach((r) => (r.total = r.shortfall + r.proportionalExtra + r.finalExtra));

  /* --- Global checks --- */
  if (totalDemandMin > slots.roomSlots) {
    note(
      "error",
      `The college must run at least ${totalDemandMin} sessions/week (fully merged), but ${slots.roomCount} rooms × ${weeklySlots} slots gives only ${slots.roomSlots} room-slots. More rooms, more periods, or fewer sessions are needed.`
    );
  }

  /* --- Overall verdict --- */
  const all: Verdict[] = [
    ...notes.map((n) => n.severity),
    ...cohorts.map((c) => c.verdict),
    ...departments.map((d) => d.verdict),
  ];
  const verdict: Verdict = all.includes("error")
    ? "error"
    : all.includes("warning")
      ? "warning"
      : "ok";

  return {
    generatedAt: new Date().toISOString(),
    slots,
    semestersChecked,
    semestersIgnored,
    cohorts,
    departments,
    reserves,
    reserveLeftover: leftover,
    splits,
    notes,
    verdict,
  };
}
