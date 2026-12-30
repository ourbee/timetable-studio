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
import { buildPlan, sectionsClash } from "@/lib/solver/plan";
import { moveTargets, softScore, solve, tryMove, verify } from "@/lib/solver/engine";
import type { SolveInput, SolveResult } from "@/lib/solver/types";

const grid: TimeGrid = defaultTimeGrid();
const general = { semestersRunning: [1], onePaperSessionPerDay: true };
let failed = 0;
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
  const input = { ...plan.input, sections: [a, twin] };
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
  assert.deepEqual([breakRows("Sem 1"), breakRows("Sem 3"), breakRows("Master")], [["P4"], ["P5"], []]);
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

console.log(failed ? `\n${failed} test(s) failed` : "\nAll tests passed");
process.exit(failed ? 1 : 0);
