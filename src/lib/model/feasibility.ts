/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The feasibility checker: plain arithmetic that answers, BEFORE any solving,
// "can a timetable exist at all — and if not, exactly why?"
//
// Key modelling notes:
//  - Demand is what the section planner will really schedule: shared classes
//    already merged or split to suit the rooms and teachers. Judging some worst
//    case instead (every cohort taught separately) raises alarms about
//    departments that turn out fine.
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
import { countsFor, isWhole, offeredIn, offeringConflicts, offeringName, offers } from "./offerings";
import { extraGroup } from "./extras";
import { headcounts, paperFinder, rowMajors, wholeStudents } from "./lookup";
import { isAway, namedFor, planningData, roomOpenTo, teachesDepartment } from "./staffing";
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

/** What one group of students studies, as the timetable will be planned. */
export type StudentCombination = {
  semester: number;
  major: string;
  strength: number | null;
  // each student takes one of the options; noPaper = nothing to schedule for it
  courses: { component: string; options: { subject: string; noPaper: boolean }[] }[];
};

export type DeptReport = {
  department: string;
  teacherCount: number;
  casFloor: number;
  ceiling: number;
  helperCount: number; // teachers of other departments who can take its classes
  demand: number; // classes per week in the timetable the app will make
  bySemester: Record<number, number>; // the same without extra classes, semester by semester
  extra: number; // how many of them are extra classes, on top of its papers
  spare: number; // most extra classes its own teachers could take
  extras: { semester: number; who: string; count: number }[]; // where it could have some
  required: number; // least classes its Courses offered rows ask for
  supplyBound: number; // off-day-aware upper bound on weekly classes
  verdict: Verdict;
  messages: string[];
};

export type ReserveRow = {
  department: string;
  teacherCount: number;
  casFloor: number;
  demand: number;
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
  combinations: StudentCombination[];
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

function largestRoomFor(rooms: Datasets["rooms"], roomType: string, department: string): number {
  // Blank room type = any room will do; a named type restricts the pool.
  const pool = rooms.filter(
    (r) => (!roomType || normName(r.type) === normName(roomType)) && roomOpenTo(r, department)
  );
  return pool.reduce((m, r) => Math.max(m, r.capacity), 0);
}

/* ---------- The checker ---------- */

export function computeFeasibility(
  allData: Datasets,
  grid: TimeGrid,
  general: GeneralSettings
): FeasibilityReport {
  const data = planningData(allData, general);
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
      const { papers, missing } = findPapers(subject, c.component, c.semester);
      missing.forEach((m) => {
        // when the department does not offer it at all, that is said instead
        if (offers(data, m, c.component, c.semester))
          missingPapers.add(`${m} as ${c.component} (Sem ${c.semester})`);
      });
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

  offeringConflicts(data, semestersChecked).forEach((m) => note("warning", m));

  /* --- Splits + the least each department must teach --- */
  const splits: SplitNote[] = [];
  const least = new Map<string, number>(); // department → classes, with everything merged
  let unknownAttendees = false;

  demands.forEach((d) => {
    const cap = largestRoomFor(data.rooms, d.roomType, d.department);
    if (cap === 0) {
      note(
        "error",
        d.roomType
          ? `Paper "${d.paperName}" needs a room of type "${d.roomType}", but ${d.department} has no such room to use.`
          : `Paper "${d.paperName}" has nowhere to meet: ${d.department} has no room to use.`
      );
      return;
    }
    const known = d.claims.filter((c) => c.attendees !== null);
    if (known.length < d.claims.length) unknownAttendees = true;
    const totalAttendees = wholeStudents(known.reduce((s, c) => s + (c.attendees as number), 0));

    const mergedSections = Math.max(1, Math.ceil(totalAttendees / cap));
    const min = d.sessionsPerWeek * mergedSections;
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

    const dept = normName(d.department);
    least.set(dept, (least.get(dept) ?? 0) + min);
  });

  if (unknownAttendees) {
    note(
      "warning",
      "Some cohorts have no TOTAL enrolment row, so their class sizes are unknown — room-split and demand figures treat them as one section. Add enrolment totals for accurate numbers."
    );
  }

  /* --- What each group of students studies --- */
  const combinations: StudentCombination[] = semestersChecked.flatMap((semester) =>
    (cohortsBySem.get(semester) ?? []).map((major) => ({
      semester,
      major,
      strength: students.strength(semester, major),
      courses: data.combinations
        .filter((c) => c.semester === semester && majorsOf(c).some((m) => normName(m) === normName(major)))
        .map((c) => ({
          component: c.component,
          options: c.options.map((subject) => ({
            subject,
            noPaper: findPapers(subject, c.component, semester).missing.length > 0,
          })),
        })),
    }))
  );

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
          findPapers(subject, c.component, c.semester).papers.forEach((p) => {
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

  /* --- What the app will actually schedule --- */
  const planned = buildPlan(data, grid, general).sections;
  const regular = planned.filter((x) => !x.extra);
  const demandOf = new Map<string, { classes: number; periods: number; bySemester: Record<number, number> }>();
  planned.forEach((x) => {
    const d = demandOf.get(normName(x.department)) ?? { classes: 0, periods: 0, bySemester: {} };
    if (!x.extra) d.bySemester[x.semester] = (d.bySemester[x.semester] ?? 0) + x.sessionsPerWeek;
    d.classes += x.sessionsPerWeek;
    d.periods += x.sessionsPerWeek * x.periodsPerSession;
    demandOf.set(normName(x.department), d);
  });

  const componentOf = new Map(data.papers.map((p) => [normName(p.name), p.component]));

  /* --- Departments: teachers vs classes --- */
  const deptNames = new Map<string, string>(); // norm → display
  data.teachers.forEach((t) => deptNames.set(normName(t.department), t.department));
  demands.forEach((d) => {
    if (!deptNames.has(normName(d.department))) deptNames.set(normName(d.department), d.department);
  });

  // what one teacher can give in a week, once their time away is taken out
  const weekOf = new Map(
    data.teachers.map((t) => {
      const away = isAway(t);
      const perDay = teachingDays(grid, null).map((d) => {
        const free = d.periods.filter((p) => !away(d.day, p)).length;
        return t.maxPerDay ? Math.min(free, t.maxPerDay) : free;
      });
      return [t, perDay.reduce((x, y) => x + y, 0)] as const;
    })
  );
  const sum = (list: Datasets["teachers"], of: (t: Datasets["teachers"][number]) => number) =>
    list.reduce((x, t) => x + of(t), 0);

  const departments: DeptReport[] = [];
  deptNames.forEach((display, key) => {
    const teachers = data.teachers.filter((t) => normName(t.department) === key);
    const helpers = data.teachers.filter(
      (t) => normName(t.department) !== key && teachesDepartment(t, display)
    );
    const all = [...teachers, ...helpers];
    const casFloor = sum(teachers, (t) => t.casMinPerWeek);
    const ceiling = sum(teachers, (t) => t.maxPerWeek);
    const most = sum(all, (t) => t.maxPerWeek);
    const freePeriods = sum(all, (t) => weekOf.get(t)!);
    const demand = demandOf.get(key) ?? { classes: 0, periods: 0, bySemester: {} };
    const who =
      `its ${teachers.length} teacher${teachers.length === 1 ? "" : "s"}` +
      (helpers.length > 0 ? ` and ${helpers.length} from other departments` : "");

    const messages: string[] = [];
    let verdict: Verdict = "ok";

    if (!data.teachers.some((t) => namedFor(t, display))) {
      verdict = "error";
      messages.push(`No teachers are recorded for ${display}, yet it has ${demand.classes} classes a week.`);
    } else {
      if ((least.get(key) ?? 0) > most) {
        verdict = "error";
        messages.push(
          `Even with every shared class merged, ${display} must teach ${least.get(key)} classes a week, but ${who} can take at most ${most}. Add teachers or reduce sessions.`
        );
      } else if (demand.classes > most) {
        verdict = "warning";
        messages.push(
          `${display} will have ${demand.classes} classes a week, but ${who} can take at most ${most}. Raise a maximum or add a teacher.`
        );
      }
      if (demand.periods > freePeriods) {
        verdict = "error";
        messages.push(
          `${display} needs ${demand.periods} periods a week, but ${who} are free for only ${freePeriods} after days off and other limits.`
        );
      }
      // told once for all departments, further down
      if (casFloor > demand.classes && verdict === "ok") verdict = "warning";
    }

    // the least each course must get, as the department states it
    const rows = (data.offerings ?? []).filter((o) => normName(o.department) === key && o.minPerWeek > 0);
    rows.forEach((o) => {
      const gets = planned
        .filter((x) => normName(x.department) === key && countsFor(o, componentOf.get(normName(x.paper)) ?? "", x.semester))
        .reduce((n, x) => n + x.sessionsPerWeek, 0);
      if (gets >= o.minPerWeek) return;
      if (verdict === "ok") verdict = "warning";
      messages.push(
        `${offeringName(o)} will have ${gets} classes a week, fewer than the ${o.minPerWeek} it needs. Add papers or sessions, or check that students can choose it.`
      );
    });
    const extras = semestersChecked.flatMap((semester) => {
      const group = extraGroup(regular, display, semester);
      const asked = planned.find((x) => x.extra && x.semester === semester && normName(x.department) === key);
      return group ? [{ semester, who: group.who, count: asked?.sessionsPerWeek ?? 0 }] : [];
    });
    const extra = extras.reduce((n, x) => n + x.count, 0);
    const supplyBound = Math.min(most || Infinity, freePeriods);

    const total = (list: typeof rows) => list.reduce((n, o) => n + o.minPerWeek, 0);
    const whole = rows.filter(isWhole);

    departments.push({
      required: Math.max(
        total(rows.filter((o) => !isWhole(o))),
        total(whole.filter((o) => offeredIn(o).length > 0)), // semester by semester
        ...whole.map((o) => o.minPerWeek)
      ),
      department: display,
      teacherCount: teachers.length,
      helperCount: helpers.length,
      casFloor,
      ceiling,
      demand: demand.classes,
      bySemester: demand.bySemester,
      extra,
      spare: Math.max(0, Math.min(ceiling, supplyBound) - (demand.classes - extra)),
      extras,
      supplyBound,
      verdict,
      messages,
    });
  });
  departments.sort((a, b) => a.department.localeCompare(b.department));
  const short = departments.filter((d) => d.teacherCount > 0 && d.casFloor > d.demand);
  if (short.length > 0)
    note(
      "warning",
      `CAS minimums: the timetable will have fewer classes than the teachers need in ${short
        .map((d) => `${d.department} (${d.demand} of ${d.casFloor})`)
        .join(", ")}. “Extra classes for departments” below suggests how to make up the rest.`
    );

  // Teachers shared between departments cannot be counted in full for each: also
  // compare each group of departments that share teachers with everyone in it.
  const group = new Map([...deptNames.keys()].map((k) => [k, k]));
  const root = (k: string): string => (group.get(k) === k ? k : root(group.get(k)!));
  data.teachers.forEach((t) =>
    deptNames.forEach((display, key) => {
      if (teachesDepartment(t, display)) group.set(root(key), root(normName(t.department)));
    })
  );
  new Set([...deptNames.keys()].map(root)).forEach((lead) => {
    const keys = [...deptNames.keys()].filter((k) => root(k) === lead);
    if (keys.length < 2) return;
    const need = keys.reduce((x, k) => x + (demandOf.get(k)?.classes ?? 0), 0);
    const give = sum(data.teachers.filter((t) => keys.includes(normName(t.department))), (t) => t.maxPerWeek);
    if (need > give)
      note(
        "warning",
        `${keys.map((k) => deptNames.get(k)).join(", ")} share teachers. Together they have ${need} classes a week, but all their teachers can take at most ${give}.`
      );
  });

  /* --- Reserve-class proposal (the agreed three-step policy) --- */
  const totalDemand = departments.reduce((s, d) => s + d.demand, 0);
  const reserves: ReserveRow[] = departments
    .filter((d) => d.teacherCount > 0)
    .map((d) => ({
      department: d.department,
      teacherCount: d.teacherCount,
      casFloor: d.casFloor,
      demand: d.demand,
      shortfall: Math.max(0, d.casFloor - d.demand),
      proportionalExtra: 0,
      finalExtra: 0,
      total: 0,
      cappedBy: null,
    }));

  const requiredReserves = reserves.reduce((s, r) => s + r.shortfall, 0);
  let leftover = Math.max(0, slots.roomSlots - totalDemand - requiredReserves);

  // Step 2: share leftover in proportion to faculty strength (capped by what
  // each department can still take: ceiling and off-day bound).
  const headroom = (r: ReserveRow) => {
    const dept = departments.find((d) => d.department === r.department)!;
    const already = r.demand + r.shortfall + r.proportionalExtra + r.finalExtra;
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
  // Extra classes only fill what is left, so they are not counted.
  const needs = regular.map((x) => ({
    size: x.size ?? 0,
    roomType: x.roomType,
    periods: x.sessionsPerWeek * x.periodsPerSession,
  }));
  const pressure = roomPressure(needs, data.rooms, grid);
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
  const tooFew = pressure.filter((p) => p.needed > p.available);
  tooFew.forEach((p) =>
    note(
      "error",
      `${describe(p)}. About ${p.needed - p.available} would be left without a room — add a room of that size, or teachers so the classes can be split.`
    )
  );
  if (tooFew.length === 0) {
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
    combinations,
    cohorts,
    departments,
    reserves,
    reserveLeftover: leftover,
    splits,
    notes,
    verdict,
  };
}
