// Regression tests for the parts a wrong timetable would come from: section
// planning, the solver and the feasibility arithmetic. Uses the built-in
// sample college only. Run with: npm test

import assert from "node:assert/strict";
import { sampleDatasets } from "@/lib/demo/sample";
import { headcounts } from "@/lib/model/lookup";
import { computeFeasibility } from "@/lib/model/feasibility";
import { validateDatasets } from "@/lib/model/validate";
import { Datasets, PaperRow, TimeGrid, defaultTimeGrid } from "@/lib/model/types";
import { breaksOn, gridFor } from "@/lib/model/breaks";
import { buildViewTable, flattenTable, listViews } from "@/lib/export/views";
import { buildEnvironment, buildPlan, sectionsClash } from "@/lib/solver/plan";
import { parseTimes, periodTime, shortBreakAfter } from "@/lib/model/times";
import { parseWorkbook } from "@/lib/xlsx/parse";
import { buildTemplateWorkbook } from "@/lib/xlsx/template";
import ExcelJS from "exceljs";
import { findClashes, gapCost, moveTargets, softScore, solve, tryMove, verify } from "@/lib/solver/engine";
import { applyMoves, applyTeachers, describeFix, fixAll, suggestFixes } from "@/lib/solver/suggest";
import { dayValue, nextSort, sortRows } from "@/lib/client/sort";
import type { SolveInput, SolveResult } from "@/lib/solver/types";

const grid: TimeGrid = defaultTimeGrid();
const general = { semestersRunning: [1], onePaperSessionPerDay: true };
let failed = 0;
const later: (() => Promise<void>)[] = [];
function testAsync(name: string, run: () => Promise<void>) {
  later.push(async () => {
    let error: unknown;
    await run().catch((e) => (error = e));
    test(name, () => {
      if (error) throw error;
    });
  });
}
function test(name: string, run: () => void) {
  try {
    run();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message.split("\n").slice(0, 6).join("\n      ")}`);
  }
}

// every weekly class is either placed once or reported missing once
function everySessionAccountedFor(input: SolveInput, r: SolveResult) {
  const seen = [...r.placements, ...r.unplaced].map((p) => `${p.sectionId}#${p.session}`);
  const want = input.sections.flatMap((s) =>
    Array.from({ length: s.sessionsPerWeek }, (_, i) => `${s.id}#${i}`)
  );
  assert.deepEqual([...seen].sort(), [...want].sort());
}

const paper = (over: Partial<PaperRow>): PaperRow => ({
  name: "P", department: "D", subject: "D", semester: 1, component: "Major",
  sessionsPerWeek: 4, periodsPerSession: 1, roomType: "", ...over,
});
// one department, one major of 40 students, one 50-seat room
const small = (papers: PaperRow[]): Datasets => ({
  combinations: [{ semester: 1, major: "D", component: "Major", compulsory: true, options: ["D"] }],
  papers,
  teachers: ["A", "B", "C"].map((initials) => ({
    initials, name: initials, department: "D", rank: "", casMinPerWeek: 0, maxPerWeek: 20, offDay: "",
  })),
  enrolment: [{ semester: 1, major: "D", component: "", option: "", students: 40 }],
  rooms: [{ room: "R1", capacity: 50, type: "Lecture" }, { room: "R2", capacity: 50, type: "Lecture" }],
});

test("the sample college is fully scheduled without clashes", () => {
  const plan = buildPlan(sampleDatasets(), grid, general);
  const r = solve(plan.input, { seed: 1 });
  assert.equal(r.unplaced.length, 0);
  assert.deepEqual(verify(plan.input, r.placements), []);
  everySessionAccountedFor(plan.input, r);
});

test("several papers of one subject, type and semester are ALL scheduled, never together", () => {
  const data = small([1, 2, 3, 4].map((n) => paper({ name: `Major ${n}`, title: `Major ${n}` })));
  const plan = buildPlan(data, grid, general);
  assert.equal(plan.sections.length, 4);
  assert.ok(sectionsClash(plan.sections[0], plan.sections[1]));
  const r = solve(plan.input, { seed: 1 });
  assert.equal(r.placements.length, 16);
  assert.equal(new Set(r.placements.map((p) => `${p.day}|${p.period}`)).size, 16);
  assert.equal(computeFeasibility(data, grid, general).cohorts[0].weeklyPeriods, 16);
});

test("different options of one component may run at the same time", () => {
  const claim = { semester: 1, major: "X", component: "IDC", attendees: 10 };
  const s = buildPlan(small([paper({})]), grid, general).sections[0];
  assert.ok(
    !sectionsClash(
      { ...s, paper: "a", claims: [{ ...claim, option: "History" }] },
      { ...s, paper: "b", claims: [{ ...claim, option: "Hindi" }] }
    )
  );
});

test("when not everything fits, the missing classes are the ones reported", () => {
  // 48 classes a week for one group, 40 periods to put them in
  const data = small(Array.from({ length: 8 }, (_, i) => paper({ name: `P${i}`, sessionsPerWeek: 6 })));
  const plan = buildPlan(data, grid, general);
  const r = solve(plan.input, { seed: 3 });
  assert.equal(r.placements.length, 40);
  everySessionAccountedFor(plan.input, r);
  assert.equal(computeFeasibility(data, grid, general).verdict, "error");
});

test("shared classes are kept small enough for the rooms that exist", () => {
  // twelve shared papers, one hall, plenty of ordinary rooms and teachers
  const majors = ["A", "B", "C", "D"];
  const subjects = Array.from({ length: 12 }, (_, i) => `S${i}`);
  const data: Datasets = {
    combinations: majors.flatMap((major) =>
      ["1", "2", "3"].map((n, k) => ({
        semester: 1, major, component: `Minor ${n}`, compulsory: true, options: subjects.slice(k * 4, k * 4 + 4),
      }))
    ),
    papers: subjects.map((s) => paper({ name: s, subject: s, department: s, component: "Minor" })),
    teachers: subjects.flatMap((s) =>
      ["x", "y", "z"].map((q) => ({
        initials: s + q, name: s, department: s, rank: "", casMinPerWeek: 0, maxPerWeek: 20, offDay: "",
      }))
    ),
    enrolment: majors.map((major) => ({ semester: 1, major, component: "", option: "", students: 120 })),
    rooms: [
      { room: "Hall", capacity: 200, type: "Lecture" },
      ...Array.from({ length: 12 }, (_, i) => ({ room: `R${i}`, capacity: 60, type: "Lecture" })),
    ],
  };
  const plan = buildPlan(data, grid, general);
  const r = solve(plan.input, { seed: 1 });
  const big = plan.sections.filter((s) => (s.size ?? 0) > 60).reduce((n, s) => n + s.sessionsPerWeek, 0);
  assert.ok(big <= 40, `${big} classes a week need the one hall`);
  assert.equal(r.unplaced.length, 0);
});

test("double periods count twice in a student's week", () => {
  const f = computeFeasibility(
    small([paper({ sessionsPerWeek: 5, periodsPerSession: 2 })]), grid, general
  );
  assert.equal(f.cohorts[0].weeklySessions, 5);
  assert.equal(f.cohorts[0].weeklyPeriods, 10);
});

test("students left over from counted options are shared by the uncounted ones", () => {
  const h = headcounts([
    { semester: 1, major: "X", component: "", option: "", students: 60 },
    { semester: 1, major: "X", component: "IDC", option: "Hindi", students: 50 },
  ]);
  const row = { semester: 1, major: "X", component: "IDC", compulsory: true, options: ["Hindi", "History", "Bengali"] };
  assert.equal(h.attendees(row, "X", "Hindi"), 50);
  assert.equal(h.attendees(row, "X", "History"), 5);
});

test("the check shows what each major studies, with ALL rows filled in", () => {
  const data = small([paper({ name: "D", subject: "D" }), paper({ name: "X", subject: "X", component: "IDC" })]);
  data.combinations.push(
    { semester: 1, major: "ALL", component: "IDC", compulsory: true, options: ["X", "Y"] },
    { semester: 3, major: "D", component: "Major", compulsory: true, options: ["D"] } // not running
  );
  assert.deepEqual(computeFeasibility(data, grid, { ...general, semestersRunning: [1] }).combinations, [
    {
      semester: 1, major: "D", strength: 40,
      courses: [
        { component: "Major", options: [{ subject: "D", noPaper: false }] },
        { component: "IDC", options: [{ subject: "X", noPaper: false }, { subject: "Y", noPaper: true }] },
      ],
    },
  ]);
});

test("small groups sharing a class are added up before rounding", () => {
  // five majors of 4 students, each spread over three subjects: 20 students in all
  const majors = ["A", "B", "C", "D", "E"];
  const options = ["X", "Y", "Z"];
  const data = small(options.map((o) => paper({ name: o, subject: o, component: "IDC" })));
  data.combinations = majors.map((major) => ({ semester: 1, major, component: "IDC", compulsory: true, options }));
  data.enrolment = majors.map((major) => ({ semester: 1, major, component: "", option: "", students: 4 }));
  assert.deepEqual(buildPlan(data, grid, general).sections.map((s) => s.size), [7, 7, 7]);
});

test("locked classes stay exactly where they are", () => {
  const plan = buildPlan(sampleDatasets(), grid, general);
  const fixed = solve(plan.input, { seed: 1 }).placements.slice(0, 25);
  const again = solve(plan.input, { seed: 99, fixed });
  fixed.forEach((f) => assert.ok(again.placements.some((p) => JSON.stringify(p) === JSON.stringify(f))));
  assert.deepEqual(verify(plan.input, again.placements), []);
});

test("spacing and capitals in department names do not matter", () => {
  const data = small([paper({ department: "  d " })]);
  data.teachers = data.teachers.slice(0, 1);
  const plan = buildPlan(data, grid, general);
  const [a] = plan.sections;
  const twin = { ...a, id: "twin", claims: a.claims.map((c) => ({ ...c, major: "Other" })) };
  const { eligible } = plan.input.staff;
  const input = { ...plan.input, sections: [a, twin], staff: { ...plan.input.staff, eligible: { ...eligible, twin: eligible[a.id] } } };
  const at = { day: "Monday", period: 1 };
  const move = tryMove(input, [{ sectionId: a.id, session: 0, ...at, room: "R1" }], { sectionId: "twin", session: 0 }, at);
  assert.equal(move.ok, false); // the only teacher is already busy
});

test("move hints agree with the move itself", () => {
  const plan = buildPlan(sampleDatasets(), grid, general);
  const { placements } = solve(plan.input, { seed: 1 });
  const hints = moveTargets(plan.input, placements, placements[7]);
  hints.forEach((hint, key) => {
    const [day, period] = key.split("|");
    assert.deepEqual(hint, tryMove(plan.input, placements, placements[7], { day, period: Number(period) }));
  });
});

test("a misspelt option in Enrolment is pointed out", () => {
  const data = small([paper({})]);
  data.enrolment.push({ semester: 1, major: "D", component: "Major", option: "Dd", students: 5 });
  assert.ok(validateDatasets(data, grid).some((i) => i.message.includes("not offered")));
});

test("a major's own row replaces the ALL row for that component", () => {
  const row = (major: string, component: string, option: string) => ({
    semester: 1, major, component, compulsory: true, options: [option],
  });
  const data = small([
    paper({ name: "D" }), paper({ name: "F", subject: "F" }),
    paper({ name: "Common AEC", subject: "English", component: "AEC" }),
    paper({ name: "Own AEC", subject: "F", component: "AEC" }),
  ]);
  data.combinations = [
    row("D", "Major", "D"), row("F", "Major", "F"), row("ALL", "AEC", "English"), row("f ", "aec", "F"),
  ];
  data.enrolment.push({ semester: 1, major: "F", component: "", option: "", students: 30 });
  const attending = () =>
    Object.fromEntries(
      buildPlan(data, grid, general).sections.map((s) => [s.paper, s.claims.map((c) => c.major.trim()).join()])
    );
  assert.deepEqual(attending(), { D: "D", F: "F", "Common AEC": "D", "Own AEC": "f" });
  assert.deepEqual(computeFeasibility(data, grid, general).cohorts.map((c) => c.weeklyPeriods), [8, 8]);

  // when every major has its own row, nobody is left for the ALL row
  data.combinations.push(row("D", "AEC", "F"));
  assert.equal("Common AEC" in attending(), false);
  assert.ok(buildPlan(data, grid, general).warnings.some((w) => w.includes("Common AEC")));
});

test("the timetable is polished, not just filled in", () => {
  const plan = buildPlan(sampleDatasets(), grid, general);
  const r = solve(plan.input, { seed: 1 });
  assert.equal(r.softScore, softScore(plan.input, r.placements));
  assert.ok(r.softScore <= 45, `comfort score ${r.softScore}`);
  assert.deepEqual(solve(plan.input, { seed: 1 }).placements, r.placements); // same seed, same result
});

// the sample college twice over, as semesters 1 and 3
const twoSemesters = (): Datasets => {
  const d = sampleDatasets();
  const again = <T extends { semester: number }>(rows: T[]) => [...rows, ...rows.map((r) => ({ ...r, semester: 3 }))];
  return {
    ...d,
    combinations: again(d.combinations),
    enrolment: again(d.enrolment),
    papers: [...d.papers, ...d.papers.map((p) => ({ ...p, semester: 3, name: `${p.name} III`, title: `${p.name} III` }))],
    teachers: [...d.teachers, ...d.teachers.map((t) => ({ ...t, initials: `${t.initials}3` }))],
    rooms: [...d.rooms, ...d.rooms.map((r) => ({ ...r, room: `${r.room} B` }))],
  };
};
const lunchGrid = (college: number, semesterBreaks?: Record<number, number>): TimeGrid => ({
  ...grid, semesterBreaks, days: grid.days.map((d) => ({ ...d, breakPeriods: college ? [college] : [] })),
});
const both = { semestersRunning: [1, 3], onePaperSessionPerDay: true };
const periodsUsed = (g: TimeGrid) => {
  const plan = buildPlan(twoSemesters(), g, both);
  const r = solve(plan.input, { seed: 1 });
  assert.equal(r.unplaced.length, 0);
  assert.deepEqual(verify(plan.input, r.placements), []);
  const semester = new Map(plan.sections.map((s) => [s.id, s.semester]));
  const used = (sem: number) =>
    new Set(r.placements.filter((p) => semester.get(p.sectionId) === sem).map((p) => p.period));
  return { plan, r, used };
};

test("the lunch break is kept free for every semester by default", () => {
  const { used } = periodsUsed(lunchGrid(4));
  assert.ok(!used(1).has(4) && !used(3).has(4));
});

test("a semester can have its own break, and the others teach through it", () => {
  const g = lunchGrid(4, { 3: 5 });
  const { plan, r, used } = periodsUsed(g);
  assert.ok(!used(1).has(4) && used(1).has(5), "Sem 1 keeps the college break");
  assert.ok(!used(3).has(5) && used(3).has(4), "Sem 3 has its own");

  // moving a class by hand obeys the same rule, and says why
  const third = r.placements.find((p) => plan.sections.find((s) => s.id === p.sectionId)!.semester === 3)!;
  const move = tryMove(plan.input, r.placements, third, { day: third.day, period: 5 });
  assert.ok(!move.ok && move.reason.includes("break for Semester 3"));

  // each student page shows its own break; the whole-college page shows none
  const draft = {
    generatedAt: "", sections: plan.sections, placements: r.placements, unplaced: [], softScore: 0, planWarnings: [],
  };
  const breakRows = (title: string) => {
    const v = listViews(draft).find((x) => x.title.startsWith(title))!;
    return flattenTable(buildViewTable(v, draft, null, g, false), "days-across")
      .rows.filter((row) => row.some((c) => c.includes("Break"))).map((row) => row[0]);
  };
  assert.deepEqual([breakRows("Sem 1"), breakRows("Sem 3"), breakRows("Whole college")], [["P4"], ["P5"], []]);
});

test("a semester can be given no break, or a break only it has", () => {
  const monday = (g: TimeGrid, sem: number | null) => breaksOn(g, g.days[0], sem);
  assert.deepEqual([monday(lunchGrid(4, { 3: 0 }), 1), monday(lunchGrid(4, { 3: 0 }), 3)], [[4], []]);
  assert.deepEqual([monday(lunchGrid(0, { 1: 5 }), 1), monday(lunchGrid(0, { 1: 5 }), 3)], [[5], []]);
  assert.deepEqual(monday(lunchGrid(4, { 3: 4 }), null), [4]); // still everyone's break
  const f = computeFeasibility(twoSemesters(), lunchGrid(0, { 1: 5 }), both);
  assert.deepEqual([...new Set(f.cohorts.map((c) => `${c.semester}:${c.weeklySlots}`))], ["1:34", "3:40"]);
});

test("the break is not counted as a gap, and double periods do not run through it", () => {
  const data = small([paper({ sessionsPerWeek: 5, periodsPerSession: 2 })]);
  const plan = buildPlan(data, lunchGrid(4), general);
  const r = solve(plan.input, { seed: 1 });
  assert.equal(r.unplaced.length, 0);
  assert.ok(r.placements.every((p) => p.period !== 3 && p.period !== 4));
  const single = buildPlan(small([paper({ sessionsPerWeek: 2 })]), lunchGrid(4), { ...general, onePaperSessionPerDay: false });
  const at = (session: number, period: number) => ({
    sectionId: single.sections[0].id, session, day: "Monday", period, room: "R1",
  });
  const around = softScore(single.input, [at(0, 3), at(1, 5)]);
  assert.equal(around, softScore(single.input, [at(0, 2), at(1, 3)]));
  assert.ok(softScore(single.input, [at(0, 2), at(1, 5)]) > around);
});

test("classes already in a new break stay visible on exports", () => {
  const plan = buildPlan(sampleDatasets(), grid, general);
  const r = solve(plan.input, { seed: 1 });
  const draft = {
    generatedAt: "", sections: plan.sections, placements: r.placements, unplaced: [], softScore: 0, planWarnings: [],
  };
  const [master] = listViews(draft);
  const lines = flattenTable(buildViewTable(master, draft, null, gridFor(lunchGrid(4), null), false), "days-across")
    .rows.flatMap((row) => row.slice(1)).flatMap((c) => c.split("\n")).filter((x) => x && !x.includes("Break"));
  assert.equal(lines.length, r.placements.length);
});

test("semester-wise and department-wise tables each hold every class once", () => {
  const g = lunchGrid(4, { 3: 5 });
  const plan = buildPlan(twoSemesters(), g, both);
  const r = solve(plan.input, { seed: 1 });
  const draft = {
    generatedAt: "", sections: plan.sections, placements: r.placements, unplaced: [], softScore: 0, planWarnings: [],
  };
  const teachers = Object.fromEntries(r.placements.map((p) => [`${p.sectionId}#${p.session}`, "ZZ"]));
  const views = listViews(draft);
  const entries = (kind: string, initials: boolean) =>
    views.filter((v) => v.kind === kind).flatMap((v) =>
      [...buildViewTable(v, draft, { teachers }, g, initials).cells.values()].flat().filter((e) => !e.contd)
    );
  assert.deepEqual(views.filter((v) => v.kind === "semester").map((v) => v.title), ["Semester 1", "Semester 3"]);
  for (const kind of ["semester", "department"]) {
    assert.equal(entries(kind, false).length, r.placements.length);
    assert.ok(entries(kind, false).every((e) => !e.text.includes("ZZ")));
    assert.ok(entries(kind, true).every((e) => e.text.endsWith("· ZZ")));
  }
  // each semester's table shows that semester's own break
  const breaks = views.filter((v) => v.kind === "semester").map((v) => buildViewTable(v, draft, null, g, false).days[0].breakPeriods);
  assert.deepEqual(breaks, [[4], [5]]);
});

testAsync("a department called History gets a sheet Excel accepts", async () => {
  const data = small([paper({ department: "History" })]);
  data.teachers = data.teachers.map((t) => ({ ...t, department: "History" }));
  const plan = buildPlan(data, grid, general);
  const r = solve(plan.input, { seed: 1 });
  const draft = {
    generatedAt: "", sections: plan.sections, placements: r.placements, unplaced: [], softScore: 0, planWarnings: [],
  };
  const tables = listViews(draft).map((v) => flattenTable(buildViewTable(v, draft, null, grid, false), "days-down"));
  assert.ok(tables.some((t) => t.sheetName === "History dept"));
  const { buildTimetableWorkbook } = await import("@/lib/export/xlsx");
  assert.ok((await buildTimetableWorkbook(tables, [])).size > 0);
});

/* ---------- the data items added in version 1.2 ---------- */

const solved = (data: Datasets, g: TimeGrid = grid, gen: Parameters<typeof buildPlan>[2] = general) => {
  const plan = buildPlan(data, g, gen);
  const r = solve(plan.input, { seed: 1 });
  assert.deepEqual(verify(plan.input, r.placements), []);
  everySessionAccountedFor(plan.input, r);
  const paperOf = new Map(plan.sections.map((x) => [x.id, x.paper]));
  const at = (name: string) =>
    r.placements.filter((p) => paperOf.get(p.sectionId) === name).map((p) => `${p.day} ${p.period}`).sort();
  return { plan, r, at };
};
// departments A and B, each with its own major, paper and (unless said) teacher
const teacher = (initials: string, department: string, over = {}) => ({
  initials, name: initials, department, rank: "", casMinPerWeek: 0, maxPerWeek: 30, offDay: "", ...over,
});
const twoDepts = (over: Partial<Datasets> = {}): Datasets => ({
  combinations: ["A", "B"].map((m) => ({ semester: 1, major: m, component: "Major", compulsory: true, options: [m] })),
  papers: ["A", "B"].map((x) => paper({ name: x, department: x, subject: x, sessionsPerWeek: 6 })),
  teachers: [teacher("TA", "A"), teacher("TB", "B")],
  enrolment: [],
  rooms: ["R1", "R2", "R3"].map((room) => ({ room, capacity: 50, type: "Lecture" })),
  ...over,
});

test("times are read the way people write them", () => {
  const read = (t: string) => parseTimes(t).times.map((x) => `${x.day.slice(0, 3)}${x.period ?? "*"}`).join(" ");
  assert.equal(read("Mon 1-3, Wed 5; fri"), "Mon1 Mon2 Mon3 Wed5 Fri*");
  assert.equal(read("Monday P2, 4, tues p3 – p4"), "Mon2 Mon4 Tue3 Tue4");
  assert.deepEqual(parseTimes("Mon 1, someday 3, 7-2").bad, ["someday 3", "7-2"]);
  assert.deepEqual(parseTimes("3").bad, ["3"]);
  assert.deepEqual(parseTimes(undefined), { times: [], bad: [] });
});

test("clock times follow the start of the day and the short breaks", () => {
  const g: TimeGrid = { ...grid, periodMinutes: 45, dayStart: "09:30", shortBreaks: [{ after: 5, minutes: 15 }] };
  assert.deepEqual([1, 4, 5, 6].map((p) => periodTime(g, p)), ["9:30–10:15", "11:45–12:30", "12:30–1:15", "1:30–2:15"]);
  assert.equal(shortBreakAfter(g, 5), "1:15–1:30");
  assert.equal(periodTime(grid, 1), "");
  const plan = buildPlan(sampleDatasets(), g, general);
  const r = solve(plan.input, { seed: 1 });
  const draft = { generatedAt: "", sections: plan.sections, placements: r.placements, unplaced: [], softScore: 0, planWarnings: [] };
  const table = buildViewTable(listViews(draft)[0], draft, null, g, false);
  for (const way of ["days-across", "days-down"] as const) {
    const t = flattenTable(table, way);
    const labels = way === "days-across" ? t.rows.map((x) => x[0]) : t.head.slice(1);
    assert.deepEqual(labels.slice(4, 7), ["P5\n12:30–1:15", "1:15–1:30", "P6\n1:30–2:15"]);
    t.rows.forEach((x) => assert.equal(x.length, t.head.length));
  }
});

test("a department gets its home room first, and others may use it when free", () => {
  const rooms = [
    { room: "R1", capacity: 50, type: "Lecture" },
    { room: "R2", capacity: 50, type: "Lecture", homeDepartments: ["b"] },
  ];
  const roomsOf = (data: Datasets, name: string) => {
    const { plan, r } = solved(data);
    const ids = new Set(plan.sections.filter((x) => x.paper === name).map((x) => x.id));
    return new Set(r.placements.filter((p) => ids.has(p.sectionId)).map((p) => p.room));
  };
  assert.deepEqual([...roomsOf(twoDepts({ rooms }), "B")], ["R2"]);
  assert.deepEqual([...roomsOf(twoDepts({ rooms }), "A")], ["R1"]);
  assert.deepEqual([...roomsOf(twoDepts({ rooms: [rooms[1]] }), "A")], ["R2"]); // open to others
  const shut = buildPlan(twoDepts({ rooms: [{ ...rooms[1], homeOnly: true }] }), grid, general);
  assert.deepEqual(shut.sections.map((x) => x.paper), ["B"]);
  assert.ok(shut.warnings.some((w) => w.includes('Skipped "A"')));
});

test("rooms and teachers are left alone when they are unavailable", () => {
  const { at } = solved(twoDepts({
    rooms: [{ room: "R1", capacity: 50, type: "Lecture", unavailable: "Mon, Tue 1-4" }],
    teachers: [teacher("TA", "A", { unavailable: "Wed 1-6" }), teacher("TB", "B", { offDay: "Friday" })],
  }), grid, { ...general, onePaperSessionPerDay: false });
  const all = [...at("A"), ...at("B")];
  assert.equal(all.length, 12);
  assert.ok(all.every((t) => !t.startsWith("Monday") && !/^Tuesday [1-4]$/.test(t)));
  assert.ok(at("A").every((t) => !/^Wednesday [1-6]$/.test(t)));
  assert.ok(at("B").every((t) => !t.startsWith("Friday")));
});

test("a teacher of two departments is never needed twice at once", () => {
  const shared = (over: object) => twoDepts({ teachers: [teacher("T", "A", { multiDept: true, ...over })] });
  for (const otherDepartments of [["B"], []]) {
    const data = shared({ otherDepartments });
    data.teachers.push(teacher("Z", "Elsewhere")); // must not help
    const { at } = solved(data);
    if (otherDepartments.length > 0) assert.equal(new Set([...at("A"), ...at("B")]).size, 12);
  }
  // two sharing teachers can cover two classes at once, but not three
  const three = twoDepts({
    teachers: [teacher("T", "A", { multiDept: true }), teacher("U", "B", { multiDept: true })],
  });
  const plan = buildPlan({ ...three, papers: [...three.papers, paper({ name: "A2", department: "A", subject: "C" })],
    combinations: [...three.combinations, { semester: 1, major: "C", component: "Major", compulsory: true, options: ["C"] }] }, grid, general);
  const [a, b, c] = plan.sections;
  const spot = { day: "Monday", period: 1 };
  const board = [{ sectionId: a.id, session: 0, ...spot, room: "R1" }];
  assert.ok(tryMove(plan.input, board, { sectionId: c.id, session: 0 }, spot).ok, "B's teacher can take A's class");
  board.push({ sectionId: b.id, session: 0, ...spot, room: "R2" });
  assert.ok(!tryMove(plan.input, board, { sectionId: c.id, session: 0 }, spot).ok);
});

test("a teacher's list of papers, daily limit and limit in a row are kept", () => {
  // both papers are A's; only T1 takes "A", so T2 cannot run two of them at once
  const free = { ...general, onePaperSessionPerDay: false };
  const oneTeacher = (over: object, gen = free) => {
    const days = new Map<string, number[]>();
    solved(twoDepts({ teachers: [teacher("TA", "A", over), teacher("TB", "B")],
      papers: [paper({ name: "A", department: "A", subject: "A", sessionsPerWeek: 18 }), paper({ name: "B", department: "B", subject: "B" })] }), grid, gen)
      .at("A").forEach((t) => { const [d, p] = t.split(" "); days.set(d, [...(days.get(d) ?? []), Number(p)]); });
    const run = (l: number[]) => { let best = 0, n = 0; for (let p = 1; p <= 12; p++) { n = l.includes(p) ? n + 1 : 0; best = Math.max(best, n); } return best; };
    return { most: Math.max(...[...days.values()].map((l) => l.length)), row: Math.max(...[...days.values()].map(run)) };
  };
  assert.equal(oneTeacher({ maxPerDay: 3 }).most, 3);
  assert.ok(oneTeacher({ offDay: "Monday", unavailable: "Tue, Wed", maxPerWeek: 30 }).row <= 4, "4 in a row unless told otherwise");
  assert.ok(oneTeacher({ maxInRow: 2 }).row <= 2);
  assert.ok(oneTeacher({}, { ...free, maxInRow: 1 } as typeof free).row <= 1);

  const data = twoDepts({
    combinations: ["A", "B"].map((m) => ({ semester: 1, major: m, component: "Major", compulsory: true, options: [m] })),
    papers: ["A", "B"].map((x) => paper({ name: x, department: "A", subject: x, sessionsPerWeek: 6 })),
    teachers: [teacher("T1", "A", { papers: ["A", "B"] }), teacher("T2", "A", { papers: ["Something else"] })],
  });
  const { at } = solved(data);
  assert.equal(new Set([...at("A"), ...at("B")]).size, 12);
});

test("a class shared by Major and CC students clashes with both, and pairs mean both subjects", () => {
  const row = (major: string, component: string, options: string[]) => ({ semester: 1, major, component, compulsory: true, options });
  const data = twoDepts({
    combinations: [row("A", "Major", ["A"]), row("Mixed", "CC", ["A + B", "A + C"])],
    papers: [
      paper({ name: "A own", department: "A", subject: "A" }),
      paper({ name: "A shared", department: "A", subject: "A", component: "Major + CC" }),
      paper({ name: "B cc", department: "B", subject: "B", component: "CC" }),
      paper({ name: "C cc", department: "B", subject: "C", component: "CC" }),
    ],
  });
  const { plan } = solved(data);
  assert.deepEqual(plan.warnings, []);
  const get = (n: string) => plan.sections.find((x) => x.paper === n)!;
  assert.ok(sectionsClash(get("A shared"), get("A own")) && sectionsClash(get("A shared"), get("B cc")));
  assert.ok(sectionsClash(get("A shared"), get("C cc")));
  assert.ok(!sectionsClash(get("A own"), get("B cc")), "CC students do not take the Major-only paper");
  assert.ok(!sectionsClash(get("B cc"), get("C cc")), "different pairs, different students");
  assert.ok(!validateDatasets(data, grid).some((i) => i.message.startsWith("No paper found")));
  data.combinations[1].options = ["A + Missing"];
  assert.ok(validateDatasets(data, grid).some((i) => i.message.includes("No paper found for Missing as CC")));
});

test("a largest group size splits a practical into batches", () => {
  const plan = buildPlan(small([paper({ maxGroup: 15, periodsPerSession: 2, sessionsPerWeek: 1 })]), grid, general);
  assert.deepEqual(plan.sections.map((x) => x.size), [14, 14, 14]);
  assert.equal(solve(plan.input, { seed: 1 }).unplaced.length, 0);
});

test("papers in a same-time group stay together, in the solver and by hand", () => {
  const data = twoDepts();
  data.papers.forEach((p) => (p.sameTime = "Joint"));
  const { plan, r, at } = solved(data);
  assert.equal(r.placements.length, 12);
  assert.deepEqual(at("A"), at("B"));
  const [first] = r.placements;
  const check = [...moveTargets(plan.input, r.placements, first).values()].find((c) => c.ok);
  assert.ok(check?.ok && check.moves.length === 2 && check.moves[0].sectionId === first.sectionId);
  const other = r.placements.filter((p) => p !== first);
  const apart = verify(plan.input, [{ ...first, day: "Saturday", period: 5 }, ...other.filter((p) => p.day !== "Saturday")]);
  assert.ok(apart.some((v) => v.includes("should meet at the same time")));
  // a locked class holds its partner too
  const again = solve(plan.input, { seed: 9, fixed: [first] });
  assert.equal(again.placements.filter((p) => p.session === first.session && p.day === first.day && p.period === first.period).length, 2);
  // the same students cannot be in both: the label is dropped, and said
  const bad = small([1, 2].map((n) => paper({ name: `M${n}`, title: `M${n}`, sameTime: "x" })));
  assert.ok(buildPlan(bad, grid, general).warnings.some((w) => w.includes("Same-time group")));
});

test("fixed times are kept, and moving such a class says why not", () => {
  const data = twoDepts();
  data.papers[0].fixedTimes = "Mon 3, Wed 4";
  data.papers[1].fixedTimes = "Mon 3";
  const { plan, r, at } = solved(data);
  assert.equal(r.unplaced.length, 0);
  assert.ok(at("A").includes("Monday 3") && at("A").includes("Wednesday 4") && at("B").includes("Monday 3"));
  const pinned = r.placements.find((p) => p.sectionId === "a#1" && p.session === 0)!;
  const move = tryMove(plan.input, r.placements, pinned, { day: "Friday", period: 1 });
  assert.ok(!move.ok && move.reason.includes("fixes this class to Monday P3"));
});

test("one long wait costs far more than the same time in short pieces", () => {
  const day = (...periods: number[]) => { const l: number[] = []; periods.forEach((p) => (l[p] = 1)); return l; };
  const cost = (l: number[], rest: number[] = [], long = true) => gapCost(l, rest, long);
  assert.equal(cost(day(1, 2, 3)), 0);
  assert.ok(cost(day(1, 6)) > 2 * cost(day(1, 3, 5, 7)));
  assert.equal(cost(day(1, 6), [], false), 8); // switched off: 2 for each free period
  assert.equal(cost(day(3, 5), [4]), 0); // lunch is not a wait
  assert.equal(cost(day(2, 6), [4]), cost(day(1, 4))); // but does not split one either
});

test("the feasibility check warns only about real shortages", () => {
  const f = computeFeasibility(twoDepts(), grid, general);
  assert.deepEqual([f.verdict === "error", f.departments.flatMap((d) => d.messages)], [false, []]);
  const lean = twoDepts({ teachers: [teacher("TA", "A", { maxPerWeek: 3 }), teacher("TB", "B")] });
  assert.ok(computeFeasibility(lean, grid, general).departments[0].messages[0].includes("at most 3"));
  // help from another department counts, but not twice over
  lean.teachers[1] = teacher("TB", "B", { multiDept: true, otherDepartments: ["A"], maxPerWeek: 8 });
  const helped = computeFeasibility(lean, grid, general);
  assert.deepEqual(helped.departments.flatMap((d) => d.messages), []);
  assert.ok(helped.notes.some((n) => n.message.includes("share teachers")));
});

test("mistakes in the new columns are explained", () => {
  const data = twoDepts();
  data.papers[0] = { ...data.papers[0], fixedTimes: "Mon 3, Xyz", sameTime: "s" };
  data.papers[1] = { ...data.papers[1], sessionsPerWeek: 2, sameTime: "S" };
  data.rooms[0] = { ...data.rooms[0], homeDepartments: ["Nowhere"], unavailable: "Mon 99" };
  data.teachers[0] = { ...data.teachers[0], papers: ["Nothing"], maxPerDay: NaN };
  const said = validateDatasets(data, grid).map((i) => i.message).join("\n");
  for (const bit of ['"Xyz" in Fixed times', "same-time group", '"Nowhere"', '"Mon 99"', '"Nothing"', "Max classes per day"])
    assert.ok(said.includes(bit), bit);
});

test("a department's courses and minimum classes are held against the plan", () => {
  const offer = (component: string, minPerWeek = 0, semesters = "") => ({ department: "A", component, semesters, minPerWeek });
  const says = (offerings: ReturnType<typeof offer>[], over: Partial<Datasets> = {}) => {
    const f = computeFeasibility({ ...twoDepts(over), offerings }, grid, general);
    return [...f.notes.map((n) => n.message), ...f.departments.flatMap((d) => d.messages)].join("\n");
  };
  assert.equal(says([offer("Major", 6), offer("ALL", 6)]).includes("A "), false); // A has exactly 6
  assert.ok(says([offer("Major", 7)]).includes("Major will have 6 classes a week, fewer than the 7"));
  assert.ok(says([offer("Major"), offer("MDC", 0, "1")]).includes("A offers MDC in Sem 1, but the Papers sheet has no such paper"));
  const numbered = { papers: [paper({ name: "A", department: "A", subject: "A", component: "CVAC-1", sessionsPerWeek: 2 })],
    combinations: [{ semester: 1, major: "B", component: "CVAC-1", compulsory: true, options: ["A"] }] };
  assert.ok(!/A (does not|offers)/.test(says([offer("CVAC")], numbered)), "CVAC covers CVAC-1");
  assert.ok(says([offer("CVAC-2")], numbered).includes("A does not offer CVAC-1"));
  // B's students may choose A for IDC, which A does not offer
  const combinations = [...twoDepts().combinations, { semester: 1, major: "B", component: "IDC", compulsory: true, options: ["A"] }];
  const text = says([offer("Major")], { combinations });
  assert.ok(text.includes("A does not offer IDC in Sem 1, but the Combinations sheet gives it to B."));
  assert.ok(!text.includes("No paper exists for A"), "said once, not twice");
  assert.ok(says([], { combinations }).includes("No paper exists for A as IDC"));
  // the timetable itself does not depend on this sheet
  assert.deepEqual(solved({ ...twoDepts(), offerings: [offer("Major", 7)] }).r.placements, solved(twoDepts()).r.placements);
});

test("every problem of a class is listed, not just the first", () => {
  const { plan } = solved(twoDepts());
  const [a, b] = plan.sections;
  const twin = { ...a, id: "twin", label: "Twin", paper: "Twin" };
  const input = {
    ...plan.input,
    sections: [a, b, twin],
    staff: { ...plan.input.staff, eligible: { ...plan.input.staff.eligible, twin: plan.input.staff.eligible[a.id] } },
  };
  const spot = { session: 0, day: "Monday", period: 1, room: "R1" };
  // same students, same teacher and same room; then B in that room as well
  const said = verify(input, [a, twin, b].map((x) => ({ ...spot, sectionId: x.id })));
  assert.equal(said.filter((v) => v.startsWith("Twin")).length, 3, said.join("\n"));
  assert.ok(said.some((v) => v.startsWith(b.label) && v.includes("already taken")));
});

test("departments can allot their own teachers", () => {
  const simple = { ...general, onePaperSessionPerDay: false, deptsAllot: true };
  // one teacher, limits that make 18 classes impossible, and a paper list that leaves A out
  const data = twoDepts({
    papers: [paper({ name: "A", department: "A", subject: "A", sessionsPerWeek: 18 }), paper({ name: "B", department: "B", subject: "B" })],
    teachers: [teacher("TA", "A", { papers: ["Other"], maxPerDay: 1, maxInRow: 1, offDay: "Monday", casMinPerWeek: 20 }), teacher("TB", "B")],
  });
  const { r, at } = solved(data, grid, simple);
  assert.equal(r.unplaced.length, 0);
  assert.equal(new Set(at("A")).size, 18, "still one teacher, so one class at a time");
  assert.ok(at("A").every((t) => !t.startsWith("Monday")), "and nobody to teach on the off-day");
  const strict = buildPlan(data, grid, { ...simple, deptsAllot: false });
  assert.ok(solve(strict.input, { seed: 1 }).unplaced.length > 0);

  // the minimums are still checked, for the department and for one semester of it
  const offerings = [{ department: "A", component: "ALL", semesters: "1", minPerWeek: 25 }];
  const f = computeFeasibility({ ...data, offerings }, grid, simple);
  const a = f.departments.find((d) => d.department === "A")!;
  assert.deepEqual([a.bySemester, a.required], [{ 1: 18 }, 25]);
  assert.ok(a.messages.some((m) => m.includes("All courses (Sem 1) will have 18 classes a week, fewer than the 25")));
  assert.ok(f.notes.some((n) => n.message.includes("CAS minimums") && n.message.includes("A (18 of 20)")));
});

test("extra classes come on top, meet when their students are free, and never cost a regular class", () => {
  const extraClasses = [{ department: "A", semester: 1, count: 3 }];
  const loose = { ...general, onePaperSessionPerDay: false };
  const data = twoDepts();
  const before = buildPlan(data, grid, loose);
  const { plan, r } = solved(data, grid, { ...loose, extraClasses });
  assert.equal(r.unplaced.length, 0);
  const x = plan.sections.find((s) => s.extra)!;
  assert.deepEqual([x.label, x.sessionsPerWeek], ["A Extra (Sem 1)", 3]);
  assert.deepEqual(plan.sections.filter((s) => !s.extra), before.sections);
  assert.ok(sectionsClash(x, plan.sections.find((s) => s.department === "A")!), "the same students");
  const regular = r.placements.filter((p) => p.sectionId !== x.id);
  const byKey = (p: { sectionId: string; session: number }) => `${p.sectionId}#${p.session}`;
  const sorted = (l: typeof regular) => [...l].sort((a, b) => byKey(a).localeCompare(byKey(b)));
  assert.deepEqual(sorted(regular), sorted(solve(before.input, { seed: 1 }).placements), "the regular week is untouched");

  // far more than the week can hold: only extras go without
  const over = buildPlan(data, grid, { ...loose, extraClasses: [{ department: "A", semester: 1, count: 60 }] });
  const missed = solve(over.input, { seed: 1 }).unplaced;
  assert.ok(missed.length > 0 && missed.every((u) => u.sectionId === x.id));

  const d = computeFeasibility(data, grid, { ...loose, extraClasses }).departments.find((q) => q.department === "A")!;
  const plain = computeFeasibility(data, grid, loose).departments.find((q) => q.department === "A")!;
  assert.deepEqual([d.demand, d.extra, d.spare, d.bySemester], [plain.demand + 3, 3, plain.spare, plain.bySemester]);
  assert.deepEqual([d.extras, plain.spare], [[{ semester: 1, who: "Major", count: 3 }], 30 - plain.demand]);

  // a semester that is not running is left alone; one without classes is mentioned
  const odd = [{ department: "A", semester: 3, count: 2 }, { department: "Gone", semester: 1, count: 2 }];
  const ignored = buildPlan(data, grid, { ...loose, extraClasses: odd });
  assert.equal(ignored.sections.some((s) => s.extra), false);
  assert.equal(ignored.warnings.filter((w) => w.startsWith("Extra classes for Gone")).length, 1);
});

// two departments whose students and rooms have nothing to do with each other
function strangers(initials: Record<string, string> = {}, rooms = ["R1", "R2"]) {
  const data = small([]);
  data.combinations = ["D", "E"].map((d) => ({ semester: 1, major: d, component: "Major", compulsory: true, options: [d] }));
  data.papers = ["D", "E"].map((d) => paper({ name: d, department: d, subject: d, sessionsPerWeek: 2 }));
  data.teachers = ["D", "E"].flatMap((d) =>
    [1, 2].map((n) => ({
      initials: `${d}${n}`, name: d, department: d, rank: "", casMinPerWeek: 0, maxPerWeek: 20, offDay: "",
      multiDept: true, otherDepartments: ["D", "E"],
    }))
  );
  data.enrolment = [];
  data.rooms = rooms.map((room) => ({ room, capacity: 50, type: "Lecture" }));
  const { sections } = buildPlan(data, grid, general);
  return buildEnvironment(sections, data, grid, general, initials);
}
const none = new Set<string>();
const spot = (sectionId: string, session: number, day: string, period: number, room: string) => ({ sectionId, session, day, period, room });

test("a room used twice is solved by another room, at the same time", () => {
  const board = [spot("d#1", 0, "Monday", 1, "R1"), spot("e#1", 0, "Monday", 1, "R1")];
  const input = strangers();
  const [clash] = findClashes(input, board);
  assert.equal(clash.kind, "room");
  assert.deepEqual([...clash.keys].sort(), ["d#1#0", "e#1#0"]);
  const [first] = suggestFixes(input, board, clash, none);
  assert.equal(first.kind, "room");
  assert.deepEqual(findClashes(input, applyMoves(board, first)), []);
  assert.equal(applyMoves(board, first)[0].period, 1);
});

test("rooms are exchanged when only an exchange helps", () => {
  // D needs the lab, where E sits although any room would do for it
  const input = strangers();
  input.rooms[1].type = "Lab";
  input.sections[0].roomType = "Lab";
  const board = [spot("d#1", 0, "Monday", 1, "R1"), spot("e#1", 0, "Monday", 1, "R2")];
  const [clash] = findClashes(input, board);
  const [first] = suggestFixes(input, board, clash, none);
  assert.equal(first.kind, "rooms");
  assert.deepEqual(applyMoves(board, first).map((p) => p.room), ["R2", "R1"]);
});

test("a teacher in two places is noticed, and a free colleague or time suggested", () => {
  const initials = { "d#1#0": "D1", "e#1#0": "D1" };
  const input = strangers(initials);
  const board = [spot("d#1", 0, "Monday", 1, "R1"), spot("e#1", 0, "Monday", 1, "R2")];
  const [clash, ...more] = findClashes(input, board);
  assert.equal(more.length, 0);
  assert.equal(clash.kind, "teacher");
  assert.match(clash.text, /D1 is also teaching “D” then/);
  const ideas = suggestFixes(input, board, clash, none);
  assert.ok(ideas.some((i) => i.kind === "time") && ideas.some((i) => i.kind === "teacher"));
  const swap = ideas.find((i) => i.kind === "teacher")!;
  assert.match(describeFix(swap, input.sections, board), /^Same time, another teacher: “[DE]” to [DE]\d, who is free then$/);
  const now = strangers(applyTeachers(initials, swap));
  assert.deepEqual(findClashes(now, board), []);
  // and by hand: the time is refused, with the reason
  const move = tryMove(input, board, { sectionId: "e#1", session: 0 }, { day: "Monday", period: 1 });
  assert.ok(!move.ok && /D1 is also teaching/.test(move.reason));
});

test("suggestions leave locked classes alone", () => {
  const input = strangers({}, ["R1"]);
  const board = [spot("d#1", 0, "Monday", 1, "R1"), spot("e#1", 0, "Monday", 1, "R1")];
  const [clash] = findClashes(input, board);
  const ideas = suggestFixes(input, board, clash, new Set(["d#1#0"]));
  assert.ok(ideas.length > 0);
  ideas.forEach((i) => assert.ok(i.moves.every((m) => m.sectionId !== "d#1")));
  assert.deepEqual(suggestFixes(input, board, clash, new Set(["d#1#0", "e#1#0"])), []);
});

testAsync("a board full of clashes can be put right in one go", async () => {
  const { input } = buildPlan(sampleDatasets(), grid, general);
  const good = solve(input, { seed: 1 }).placements;
  // push every fifth class into the first period of its day
  const bad = good.map((p, i) => (i % 5 === 0 ? { ...p, period: 1 } : p));
  const before = findClashes(input, bad).length;
  assert.ok(before > 5, `only ${before} clashes to fix`);
  const lock = new Set([`${bad[1].sectionId}#${bad[1].session}`]);
  const fixed = await fixAll(input, bad, lock);
  assert.deepEqual(verify(input, fixed), []);
  assert.equal(fixed.length, bad.length);
  assert.deepEqual(fixed[1], bad[1]);
});

test("a new timetable keeps every class with its teacher, never in two places", () => {
  // one person takes everything in both departments
  const input = strangers({ "d#1#0": "D1", "d#1#1": "D1", "e#1#0": "D1", "e#1#1": "D1" });
  const r = solve(input, { seed: 1 });
  assert.equal(r.unplaced.length, 0);
  assert.equal(new Set(r.placements.map((p) => `${p.day}|${p.period}`)).size, 4);
});

testAsync("every column survives the workbook, and older workbooks still open", async () => {
  const data = twoDepts();
  data.papers[0] = { ...data.papers[0], title: "A", component: "Major + CC", maxGroup: 20, sameTime: "s", fixedTimes: "Mon 3" };
  data.papers[1] = { ...data.papers[1], title: "B", maxGroup: 0, sameTime: "", fixedTimes: "" };
  data.teachers = [
    teacher("TA", "A", { multiDept: true, otherDepartments: ["B"], papers: ["A", "B"], unavailable: "Mon 1-3", maxPerDay: 4, maxInRow: 2 }),
    teacher("TB", "B", { multiDept: true, otherDepartments: [], papers: [], unavailable: "", maxPerDay: 0, maxInRow: 0 }),
  ];
  data.rooms = [{ room: "R1", capacity: 50, type: "Lab", homeDepartments: ["A", "B"], homeOnly: true, unavailable: "Fri" }];
  data.offerings = [{ department: "A", component: "AEC", semesters: "1, 3", minPerWeek: 8 }];
  const file = await (await buildTemplateWorkbook(data)).arrayBuffer();
  const back = await parseWorkbook(file);
  assert.deepEqual(back.problems, []);
  assert.deepEqual(back.data, data);

  // the same file as version 1.1 wrote it: without the new columns
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file);
  for (const [sheet, keep] of [["Papers", 8], ["Teachers", 7], ["Rooms", 3]] as const)
    wb.getWorksheet(sheet)!.spliceColumns(keep + 1, 20);
  wb.removeWorksheet("Courses offered");
  const old = await parseWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  assert.deepEqual(old.problems, []);
  assert.equal(old.data.offerings, undefined); // so what was typed by hand is kept
  assert.deepEqual([old.data.teachers[0].multiDept, old.data.rooms[0].homeOnly, old.data.papers[0].maxGroup], [false, false, 0]);
});

test("sorting a table: numbers by size, blanks last both ways, ties and the third click keep the order", () => {
  const rows = [{ id: 1, v: "Room 10" }, { id: 2, v: "" }, { id: 3, v: "room 2" }, { id: 4, v: "Room 10" }];
  const ids = (desc: boolean) => sortRows(rows, { by: "v", desc }, (r) => r.v).map((r) => r.id);
  assert.deepEqual(ids(false), [3, 1, 4, 2]);
  assert.deepEqual(ids(true), [1, 4, 3, 2]);
  assert.deepEqual(sortRows([10, 9, 100], { by: "", desc: false }, (n) => n), [9, 10, 100]);
  assert.deepEqual(sortRows(["Wednesday", "", "Monday"], { by: "", desc: false }, dayValue), ["Monday", "Wednesday", ""]);
  const up = nextSort(null, "v");
  const down = nextSort(up, "v");
  assert.deepEqual([up, down, nextSort(down, "v")], [{ by: "v", desc: false }, { by: "v", desc: true }, null]);
});

void (async () => {
for (const run of later) await run();
console.log(failed ? `\n${failed} test(s) failed` : "\nAll tests passed");
process.exit(failed ? 1 : 0);

})();
