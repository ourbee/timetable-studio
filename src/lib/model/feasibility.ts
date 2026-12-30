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
  normName,
} from "./types";
import { teachingDays } from "./breaks";
import { headcounts, paperFinder, rowMajors } from "./lookup";
import { buildPlan, roomPressure } from "@/lib/solver/plan";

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
  weeklyPeriods: number; // double periods count twice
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
  periodsPerSession: number;
  roomType: string;
  // one entry per (cohort, component) that needs this paper
  claims: { semester: number; major: string; component: string; attendees: number | null }[];
};

function teachingPeriods(grid: TimeGrid, semester: number | null) {
  return teachingDays(grid, semester).map((d) => ({ day: d.day, teachingPeriods: d.periods.length }));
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
  const dayList = teachingPeriods(grid, null);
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
  const students = headcounts(data.enrolment);
  const majorsOf = rowMajors(data.combinations);

  const cohortsBySem = new Map<number, string[]>();
  data.combinations.forEach((c) => {
    if (!semestersChecked.includes(c.semester) || normName(c.major) === "all") return;
    const list = cohortsBySem.get(c.semester) ?? [];
    if (!list.some((m) => normName(m) === normName(c.major))) list.push(c.major);
    cohortsBySem.set(c.semester, list);
  });

  /* --- Build per-paper demand from the combination structure --- */
  const findPapers = paperFinder(data.papers);

  const demands = new Map<string, PaperDemand>();
  const missingPapers = new Set<string>();

  data.combinations.forEach((c) => {
    if (!semestersChecked.includes(c.semester)) return;
    const majors = majorsOf(c);
    if (majors.length === 0) return;
    c.options.forEach((subject) => {
      const papers = findPapers(subject, c.component, c.semester);
      if (papers.length === 0) missingPapers.add(`${subject} as ${c.component} (Sem ${c.semester})`);
      papers.forEach((paper) => {
        const key = normName(paper.name);
        const d = demands.get(key) ?? {
          paperName: paper.name,
          department: paper.department,
          sessionsPerWeek: paper.sessionsPerWeek,
          periodsPerSession: paper.periodsPerSession,
          roomType: paper.roomType,
          claims: [],
        };
        majors.forEach((major) => {
          d.claims.push({
            semester: c.semester,
            major,
            component: c.component,
            attendees: students.attendees(c, major, subject),
          });
        });
        demands.set(key, d);
      });
    });
  });

  missingPapers.forEach((m) =>
    note("error", `No paper exists for ${m} — the Papers sheet must cover it before a timetable can include it.`)
  );

  /* --- Splits + per-paper session range --- */
  const splits: SplitNote[] = [];
  const perDept = new Map<string, { min: number; max: number; minPeriods: number }>();
  let unknownAttendees = false;

  demands.forEach((d) => {
    const cap = largestRoomFor(data.rooms, d.roomType);
    if (cap === 0) {
      note(
        "error",
        d.roomType
          ? `Paper "${d.paperName}" needs a room of type "${d.roomType}", but no such room exists.`
          : `Paper "${d.paperName}" has nowhere to meet — the Rooms sheet is empty.`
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

    const cur = perDept.get(normName(d.department)) ?? { min: 0, max: 0, minPeriods: 0 };
    cur.minPeriods += min * d.periodsPerSession;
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

  semestersChecked.forEach((sem) => {
    // a semester with its own break has its own number of teaching periods
    const semDays = teachingPeriods(grid, sem);
    const enabledDayCount = semDays.filter((d) => d.teachingPeriods > 0).length;
    const weeklySlots = semDays.reduce((s, d) => s + d.teachingPeriods, 0);
    (cohortsBySem.get(sem) ?? []).forEach((major) => {
      const problems: string[] = [];
      let sessions = 0;
      let weekly = 0; // in periods, so a double period fills two slots
      data.combinations.forEach((c) => {
        if (c.semester !== sem) return;
        if (!majorsOf(c).some((m) => normName(m) === normName(major))) return;
        // A student takes one option but ALL of its papers. Options can differ
        // in weekly load, so take the heaviest one to be safe.
        let heaviest = { sessions: 0, periods: 0 };
        c.options.forEach((subject) => {
          const load = { sessions: 0, periods: 0 };
          findPapers(subject, c.component, c.semester).forEach((p) => {
            load.sessions += p.sessionsPerWeek;
            load.periods += p.sessionsPerWeek * p.periodsPerSession;
            if (general.onePaperSessionPerDay && p.sessionsPerWeek > enabledDayCount) {
              problems.push(
                `"${p.name}" needs ${p.sessionsPerWeek} sessions/week but only ${enabledDayCount} working days exist — impossible while "one session of a paper per day" is on.`
              );
            }
          });
          if (load.periods > heaviest.periods) heaviest = load;
        });
        sessions += heaviest.sessions;
        weekly += heaviest.periods;
      });

      let verdict: Verdict = "ok";
      if (weekly > weeklySlots) {
        verdict = "error";
        problems.unshift(
          `Students must attend ${weekly} periods/week but the grid only has ${weeklySlots} slots. This cohort's bundle cannot fit — reduce sessions or extend the grid.`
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
        strength: students.strength(sem, major),
        weeklySessions: sessions,
        weeklyPeriods: weekly,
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
    const demand = perDept.get(key) ?? { min: 0, max: 0, minPeriods: 0 };

    // Off-day-aware bound: on each day the department can run at most
    // (teachers not on off-day) parallel classes in each period.
    const teachingPeriodsFree = dayList.reduce((s, d) => {
      const available = teachers.filter((t) => normName(t.offDay) !== normName(d.day)).length;
      return s + d.teachingPeriods * available;
    }, 0);
    const supplyBound = Math.min(ceiling || Infinity, teachingPeriodsFree);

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
      if (demand.minPeriods > teachingPeriodsFree) {
        verdict = "error";
        messages.push(
          `After off-days ${display}'s teachers have ${teachingPeriodsFree} free periods a week — below the ${demand.minPeriods} its classes need.`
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
  // The planner has already sized every class for the rooms that exist, as far
  // as each department's teachers allow. What is still too tight here will
  // leave classes without a room, whatever the solver tries.
  const planned = buildPlan(data, grid, general).sections.map((x) => ({
    size: x.size ?? 0,
    roomType: x.roomType,
    periods: x.sessionsPerWeek * x.periodsPerSession,
  }));
  const pressure = roomPressure(planned, data.rooms, weeklySlots);
  const describe = (p: (typeof pressure)[number]) => {
    const kind = p.roomType ? `${p.roomType.toLowerCase()} classes` : "classes";
    const which =
      p.over === 0
        ? `All ${kind} together`
        : `${kind[0].toUpperCase()}${kind.slice(1)} of more than ${p.over} students`;
    const where =
      p.rooms.length <= 4 ? p.rooms.join(", ") : `the ${p.rooms.length} rooms that can hold them`;
    return `${which} need ${p.needed} periods a week, but ${where} can give only ${p.available}`;
  };
  const short = pressure.filter((p) => p.needed > p.available);
  short.forEach((p) =>
    note(
      "error",
      `${describe(p)}. About ${p.needed - p.available} would be left without a room — add a room of that size, or teachers so the classes can be split.`
    )
  );
  if (short.length === 0) {
    const tightest = pressure
      .filter((p) => p.needed > p.available * 0.9)
      .sort((a, b) => b.needed / b.available - a.needed / a.available)[0];
    if (tightest) note("warning", `${describe(tightest)} — over 90% full, so there is little room to move classes around.`);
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
