/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// The Feasibility Check page: runs the pure arithmetic checker over the
// stored data and settings, and renders the plain-English report.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExtraClasses } from "@/components/ExtraClasses";
import { CombinationList } from "@/components/CombinationList";
import { SortTh } from "@/components/SortTh";
import { Fold, FoldedList, Notice, Page } from "@/components/ui";
import {
  DATASET_KEYS,
  Datasets,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
  normName,
} from "@/lib/model/types";
import type { CohortLoad, DeptReport, FeasibilityReport, ReserveRow, Verdict } from "@/lib/model/feasibility";
import { loadData, saveData } from "@/lib/client/api";
import { SortValue, sortRows, useSort } from "@/lib/client/sort";

const VERDICT_STYLE: Record<Verdict, string> = {
  ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  error: "bg-red-50 text-red-800 border-red-200",
};

const VERDICT_CHIP: Record<Verdict, string> = {
  ok: "bg-emerald-100 text-emerald-800",
  warning: "bg-amber-100 text-amber-800",
  error: "bg-red-100 text-red-700",
};

const VERDICT_WORD: Record<Verdict, string> = {
  ok: "Looks feasible",
  warning: "Feasible, with things to watch",
  error: "Not feasible as entered",
};

// What each column of the three tables sorts by; problems come before "OK".
const VERDICT_ORDER: Record<Verdict, number> = { error: 0, warning: 1, ok: 2 };

function cohortValue(c: CohortLoad, by: string): SortValue {
  switch (by) {
    case "semester": return c.semester;
    case "major": return c.major;
    case "strength": return c.strength;
    case "periods": return c.weeklyPeriods;
    default: return VERDICT_ORDER[c.verdict];
  }
}

function deptValue(d: DeptReport, by: string): SortValue {
  switch (by) {
    case "department": return d.department;
    case "teachers": return d.teacherCount + d.helperCount;
    case "classes": return d.demand;
    case "required": return d.required || null;
    case "casFloor": return d.casFloor;
    case "ceiling": return d.ceiling;
    case "usable": return d.supplyBound;
    case "verdict": return VERDICT_ORDER[d.verdict];
    default: return d.bySemester[Number(by.slice(3))]; // "sem1", "sem2", …
  }
}

function reserveValue(r: ReserveRow, by: string): SortValue {
  switch (by) {
    case "department": return r.department;
    case "teachers": return r.teacherCount;
    case "classes": return r.demand;
    case "shortfall": return r.shortfall;
    case "proportional": return r.proportionalExtra;
    case "final": return r.finalExtra;
    default: return r.total;
  }
}

function Chip({ v }: { v: Verdict }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${VERDICT_CHIP[v]}`}>
      {v === "ok" ? "OK" : v === "warning" ? "Watch" : "Problem"}
    </span>
  );
}

export default function FeasibilityPage() {
  const [report, setReport] = useState<FeasibilityReport | null>(null);
  const [empty, setEmpty] = useState(false);
  const [inputs, setInputs] = useState<{ data: Datasets; grid: TimeGrid; general: GeneralSettings } | null>(null);
  const [saveError, setSaveError] = useState("");
  const cohortSort = useSort();
  const deptSort = useSort();
  const reserveSort = useSort();

  useEffect(() => {
    // Load everything, then run the checker locally (it is pure arithmetic).
    void (async () => {
      const grid = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
      const general = (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
      const data = {} as Datasets;
      for (const key of DATASET_KEYS) {
        (data as unknown as Record<string, unknown[]>)[key] =
          (await loadData<unknown[]>(`dataset:${key}`)) ?? [];
      }
      if (data.combinations.length === 0 && data.papers.length === 0) {
        setEmpty(true);
        return;
      }
      const { computeFeasibility } = await import("@/lib/model/feasibility");
      setInputs({ data, grid, general });
      setReport(computeFeasibility(data, grid, general));
    })();
  }, []);

  // The only thing to change on this page, so it is saved at once.
  async function setExtra(department: string, semester: number, count: number) {
    if (!inputs || !report) return;
    const is = (x: { department: string; semester: number }, d: string, s: number) =>
      x.semester === s && normName(x.department) === normName(d);
    // rows whose department no longer teaches in that semester go too
    const rows = (inputs.general.extraClasses ?? []).filter(
      (x) =>
        !is(x, department, semester) &&
        (!report.semestersChecked.includes(x.semester) ||
          report.departments.some((d) => d.extras.some((e) => is(x, d.department, e.semester))))
    );
    if (count > 0) rows.push({ department, semester, count });
    // always in the same order, so putting a number back leaves the timetable up to date
    rows.sort((a, b) => a.department.localeCompare(b.department) || a.semester - b.semester);
    const general = { ...inputs.general, extraClasses: rows.length > 0 ? rows : undefined };
    setInputs({ ...inputs, general });
    const { computeFeasibility } = await import("@/lib/model/feasibility");
    setReport(computeFeasibility(inputs.data, inputs.grid, general));
    const r = await saveData("general", general);
    setSaveError(r.ok ? "" : `NOT saved: ${r.error}`);
  }

  if (empty)
    return (
      <Page title="Check it's possible">
        <Notice tone="warning">
          There is no data yet.{" "}
          <Link href="/import" className="font-medium underline">
            Add your data
          </Link>{" "}
          first.
        </Notice>
      </Page>
    );
  if (!report)
    return (
      <Page title="Check it's possible">
        <p className="mt-4 text-slate-500">Checking…</p>
      </Page>
    );

  // everything the report found, most serious first, in one list
  const found = [
    ...report.notes.map((n) => ({ severity: n.severity, text: n.message })),
    ...report.cohorts.flatMap((c) =>
      c.problems.map((p) => ({ severity: c.verdict, text: `Sem ${c.semester} ${c.major}: ${p}` }))
    ),
    ...report.departments.flatMap((d) =>
      d.messages.map((m) => ({ severity: d.verdict, text: `${d.department}: ${m}` }))
    ),
  ];
  const mustFix = found.filter((x) => x.severity === "error").map((x) => x.text);
  const watch = found.filter((x) => x.severity !== "error").map((x) => x.text);
  const extras = report.departments.reduce((n, d) => n + d.extra, 0);
  const hasMinimums = report.departments.some((d) => d.required > 0);
  const count = (list: { verdict: Verdict }[]) => {
    const n = list.filter((x) => x.verdict !== "ok").length;
    return n === 0 ? `all ${list.length} fine` : `${n} of ${list.length} need a look`;
  };

  return (
    <Page title="Check it's possible" intro="Plain arithmetic, before anything is generated: is there enough time, room and staff?">
      <div className={`mt-5 rounded-xl border px-5 py-4 ${VERDICT_STYLE[report.verdict]}`}>
        <p className="text-lg font-semibold">{VERDICT_WORD[report.verdict]}</p>
        <p className="mt-0.5 text-sm opacity-80">
          Semester(s) {report.semestersChecked.join(", ") || "—"} · {report.slots.roomCount} rooms ·{" "}
          {report.slots.weeklySlots} teaching periods a week
        </p>
      </div>

      {mustFix.length > 0 && (
        <Notice tone="error">
          <p className="font-semibold">Fix first</p>
          <FoldedList items={mustFix} show={8} />
        </Notice>
      )}
      {watch.length > 0 && (
        <Notice tone="warning">
          <p className="font-semibold">Worth knowing</p>
          <FoldedList items={watch} />
        </Notice>
      )}

      {report.combinations.length > 0 && (
        <Fold
          title="Subject combinations"
          summary={`what each of the ${report.combinations.length} groups of students studies`}
        >
          <p className="mt-1 text-sm text-slate-600">
            These come from the{" "}
            <Link href="/data" className="font-medium underline">
              Combinations table
            </Link>{" "}
            on the Data page; change them there. Where there is a choice, the app keeps every
            option free of clashes with the rest of that group&apos;s classes.
          </p>
          <CombinationList items={report.combinations} />
        </Fold>
      )}

      <Fold title="Student load" summary={count(report.cohorts)}>
        <p className="mt-1 text-sm text-slate-600">
          Every class in a cohort&apos;s bundle occupies one of the week&apos;s{" "}
          {report.slots.weeklySlots} slots for those students — the bundle must fit.
        </p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <SortTh by="semester" {...cohortSort} className="py-1.5 pr-2">Sem</SortTh>
              <SortTh by="major" {...cohortSort} className="py-1.5 pr-2">Major</SortTh>
              <SortTh by="strength" {...cohortSort} className="py-1.5 pr-2">Strength</SortTh>
              <SortTh by="periods" {...cohortSort} className="py-1.5 pr-2">Periods/week</SortTh>
              <SortTh by="verdict" {...cohortSort} className="py-1.5 pr-2">Status</SortTh>
            </tr>
          </thead>
          <tbody>
            {sortRows(report.cohorts, cohortSort.sort, cohortValue).map((c, i) => (
              <tr key={i} className="border-b border-slate-100 last:border-0">
                <td className="py-1.5 pr-2">{c.semester}</td>
                <td className="py-1.5 pr-2 font-medium">{c.major}</td>
                <td className="py-1.5 pr-2">{c.strength ?? "?"}</td>
                <td className="py-1.5 pr-2">
                  {c.weeklyPeriods} of {c.weeklySlots}
                </td>
                <td className="py-1.5">
                  <Chip v={c.verdict} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Fold>

      <Fold title="Departments: classes needed, capacity and CAS" summary={count(report.departments)}>
        <p className="mt-1 text-sm text-slate-600">
          Classes a week are the ones the app will schedule, with shared classes already merged or
          split to suit your rooms. CAS floor = the classes the department&apos;s teachers must get in
          total.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <SortTh by="department" {...deptSort} className="py-1.5 pr-2">Department</SortTh>
                <SortTh by="teachers" {...deptSort} className="py-1.5 pr-2">Teachers</SortTh>
                <SortTh by="classes" {...deptSort} className="py-1.5 pr-2">Classes/wk</SortTh>
                {report.semestersChecked.map((s) => (
                  <SortTh key={s} by={`sem${s}`} {...deptSort} className="whitespace-nowrap py-1.5 pr-2 font-normal">Sem {s}</SortTh>
                ))}
                {hasMinimums && <SortTh by="required" {...deptSort} className="py-1.5 pr-2">Needs at least</SortTh>}
                <SortTh by="casFloor" {...deptSort} className="py-1.5 pr-2">CAS floor</SortTh>
                <SortTh by="ceiling" {...deptSort} className="py-1.5 pr-2">Ceiling</SortTh>
                <SortTh by="usable" {...deptSort} className="py-1.5 pr-2">Usable*</SortTh>
                <SortTh by="verdict" {...deptSort} className="py-1.5 pr-2">Status</SortTh>
              </tr>
            </thead>
            <tbody>
              {sortRows(report.departments, deptSort.sort, deptValue).map((d, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{d.department}</td>
                  <td className="py-1.5 pr-2">
                    {d.teacherCount}
                    {d.helperCount > 0 && ` + ${d.helperCount} shared`}
                  </td>
                  <td className="py-1.5 pr-2">
                    {d.demand - d.extra}
                    {d.extra > 0 && ` + ${d.extra} extra`}
                  </td>
                  {report.semestersChecked.map((s) => (
                    <td key={s} className="py-1.5 pr-2 text-slate-500">{d.bySemester[s] ?? "–"}</td>
                  ))}
                  {hasMinimums && <td className="py-1.5 pr-2">{d.required || "–"}</td>}
                  <td className="py-1.5 pr-2">{d.casFloor}</td>
                  <td className="py-1.5 pr-2">{d.ceiling}</td>
                  <td className="py-1.5 pr-2">{d.supplyBound}</td>
                  <td className="py-1.5">
                    <Chip v={d.verdict} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          *Usable = weekly classes possible after off-days, unavailable times and daily limits, with help from
          teachers shared with other departments.
        </p>
      </Fold>

      <Fold title="Extra classes for departments" summary={extras > 0 ? `${extras} a week` : "optional, none given"}>
        <p className="mt-1 text-sm text-slate-600">
          Give a department more classes than its papers need, for tutorials or remedial work, and let it decide who
          takes them. Each extra class meets when that semester&apos;s students are free: the Major students where the
          department has a Major, otherwise the group named beside the box. Regular classes are always placed first.
          Changes are saved as you type; then{" "}
          <Link href="/generate" className="font-medium underline">
            generate
          </Link>{" "}
          the timetable again.
        </p>
        {saveError && <Notice tone="error">{saveError}</Notice>}
        <ExtraClasses
          departments={report.departments}
          reserves={report.reserves}
          semesters={report.semestersChecked}
          onChange={setExtra}
        />
        <p className="mt-2 text-xs text-slate-500">
          “Can still take” is what is left of the department&apos;s own teachers&apos; “Max classes” on the Data page.
          “Suggested” is how many more to give, on top of any you have typed.
        </p>
        <details className="mt-3 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer text-sm font-medium">How the suggestions are worked out</summary>
          <p className="mt-2 text-sm text-slate-600">
            Three steps, in order: <span className="font-medium">1)</span> cover every
            department&apos;s CAS shortfall; <span className="font-medium">2)</span> share the
            remaining free grid capacity in proportion to faculty strength;{" "}
            <span className="font-medium">3)</span> place any last classes only where teachers
            can realistically take them.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <SortTh by="department" {...reserveSort} className="py-1.5 pr-2">Department</SortTh>
                  <SortTh by="teachers" {...reserveSort} className="py-1.5 pr-2">Teachers</SortTh>
                  <SortTh by="classes" {...reserveSort} className="py-1.5 pr-2">Classes/wk</SortTh>
                  <SortTh by="shortfall" {...reserveSort} className="py-1.5 pr-2">1 · CAS shortfall</SortTh>
                  <SortTh by="proportional" {...reserveSort} className="py-1.5 pr-2">2 · Proportional</SortTh>
                  <SortTh by="final" {...reserveSort} className="py-1.5 pr-2">3 · Final</SortTh>
                  <SortTh by="total" {...reserveSort} className="py-1.5 pr-2 font-semibold">Suggested</SortTh>
                </tr>
              </thead>
              <tbody>
                {sortRows(report.reserves, reserveSort.sort, reserveValue).map((r, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-0">
                    <td className="py-1.5 pr-2 font-medium">{r.department}</td>
                    <td className="py-1.5 pr-2">{r.teacherCount}</td>
                    <td className="py-1.5 pr-2">{r.demand}</td>
                    <td className="py-1.5 pr-2">{r.shortfall}</td>
                    <td className="py-1.5 pr-2">{r.proportionalExtra}</td>
                    <td className="py-1.5 pr-2">{r.finalExtra}</td>
                    <td className="py-1.5 pr-2 font-semibold">{r.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.reserveLeftover > 0 && (
            <p className="mt-2 text-sm text-slate-600">
              {report.reserveLeftover} room-slot(s) remain unallocated — no department can
              realistically staff more.
            </p>
          )}
        </details>
      </Fold>

      {report.splits.length > 0 && (
        <Fold title="Classes that must split into sections" summary={`${report.splits.length}`}>
          <p className="mt-1 text-sm text-slate-600">
            These groups exceed every suitable room, so parallel sections are unavoidable
            (each needs its own teacher and room at the same time).
          </p>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {report.splits.map((s, i) => (
              <li key={i} className="rounded-lg bg-slate-50 px-4 py-2.5">
                {s.detail}
              </li>
            ))}
          </ul>
        </Fold>
      )}

      <p className="mt-6 text-xs text-slate-400">
        Report generated {new Date(report.generatedAt).toLocaleString()}. Change data or
        settings and revisit this page to re-check.
      </p>
    </Page>
  );
}
