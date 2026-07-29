/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// The Feasibility Check page: runs the pure arithmetic checker over the
// stored data and settings, and renders the plain-English report.

import { useEffect, useState } from "react";
import {
  DATASET_KEYS,
  Datasets,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
} from "@/lib/model/types";
import type { FeasibilityReport, Verdict } from "@/lib/model/feasibility";
import { loadData } from "@/lib/client/api";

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
      setReport(computeFeasibility(data, grid, general));
    })();
  }, []);

  if (empty) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Feasibility Check</h1>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No data to check yet — load your workbook (or the sample) on the Import &amp; Data
          page first.
        </p>
      </main>
    );
  }

  if (!report) {
    return <main className="mx-auto max-w-4xl px-6 py-12 text-slate-500">Checking…</main>;
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Feasibility Check</h1>
      <p className="mt-1 text-slate-600">
        Plain arithmetic, before any solving: can a timetable exist at all — and if not,
        exactly why not.
      </p>

      <div className={`mt-6 rounded-xl border px-5 py-4 ${VERDICT_STYLE[report.verdict]}`}>
        <p className="text-lg font-semibold">{VERDICT_WORD[report.verdict]}</p>
        <p className="mt-0.5 text-sm opacity-80">
          Checked semester(s) {report.semestersChecked.join(", ") || "—"} ·{" "}
          {report.slots.roomCount} rooms · {report.slots.weeklySlots} teaching slots/week ·{" "}
          {report.slots.roomSlots} room-slots in total
        </p>
      </div>

      {report.notes.length > 0 && (
        <section className="mt-6 space-y-2">
          {report.notes.map((n, i) => (
            <p key={i} className={`rounded-lg border px-4 py-3 text-sm ${VERDICT_STYLE[n.severity]}`}>
              {n.message}
            </p>
          ))}
        </section>
      )}

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Student load, cohort by cohort</h2>
        <p className="mt-1 text-sm text-slate-600">
          Every class in a cohort&apos;s bundle occupies one of the week&apos;s{" "}
          {report.slots.weeklySlots} slots for those students — the bundle must fit.
        </p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-1.5 pr-2">Sem</th>
              <th className="py-1.5 pr-2">Major</th>
              <th className="py-1.5 pr-2">Strength</th>
              <th className="py-1.5 pr-2">Classes/week</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {report.cohorts.map((c, i) => (
              <tr key={i} className="border-b border-slate-100 last:border-0">
                <td className="py-1.5 pr-2">{c.semester}</td>
                <td className="py-1.5 pr-2 font-medium">{c.major}</td>
                <td className="py-1.5 pr-2">{c.strength ?? "?"}</td>
                <td className="py-1.5 pr-2">
                  {c.weeklySessions} of {c.weeklySlots}
                </td>
                <td className="py-1.5">
                  <Chip v={c.verdict} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {report.cohorts.flatMap((c) => c.problems).length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-red-800">
            {report.cohorts.flatMap((c) =>
              c.problems.map((p, i) => (
                <li key={c.major + i}>
                  ✕ <span className="font-medium">{c.major}:</span> {p}
                </li>
              ))
            )}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Departments: demand vs capacity vs CAS</h2>
        <p className="mt-1 text-sm text-slate-600">
          Demand is a range: the low end assumes shared classes are merged wherever a room
          allows; the high end gives every cohort its own class. CAS floor = the classes the
          department&apos;s teachers must get in total.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-1.5 pr-2">Department</th>
                <th className="py-1.5 pr-2">Teachers</th>
                <th className="py-1.5 pr-2">Demand/wk</th>
                <th className="py-1.5 pr-2">CAS floor</th>
                <th className="py-1.5 pr-2">Ceiling</th>
                <th className="py-1.5 pr-2">Usable*</th>
                <th className="py-1.5" />
              </tr>
            </thead>
            <tbody>
              {report.departments.map((d, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{d.department}</td>
                  <td className="py-1.5 pr-2">{d.teacherCount}</td>
                  <td className="py-1.5 pr-2">
                    {d.demandMin === d.demandMax ? d.demandMin : `${d.demandMin}–${d.demandMax}`}
                  </td>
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
          *Usable = weekly classes possible after subtracting each teacher&apos;s off-day.
        </p>
        {report.departments.flatMap((d) => d.messages).length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-slate-700">
            {report.departments.flatMap((d) =>
              d.messages.map((m, i) => (
                <li key={d.department + i}>
                  {d.verdict === "error" ? "✕" : "⚠"}{" "}
                  <span className="font-medium">{d.department}:</span> {m}
                </li>
              ))
            )}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Reserve-class proposal</h2>
        <p className="mt-1 text-sm text-slate-600">
          Three steps, in order: <span className="font-medium">1)</span> cover every
          department&apos;s CAS shortfall; <span className="font-medium">2)</span> share the
          remaining free grid capacity in proportion to faculty strength;{" "}
          <span className="font-medium">3)</span> place any last classes only where teachers
          can realistically take them. This is a proposal — you decide what to adopt when
          sections are planned.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-1.5 pr-2">Department</th>
                <th className="py-1.5 pr-2">Teachers</th>
                <th className="py-1.5 pr-2">Curriculum</th>
                <th className="py-1.5 pr-2">1 · CAS shortfall</th>
                <th className="py-1.5 pr-2">2 · Proportional</th>
                <th className="py-1.5 pr-2">3 · Final</th>
                <th className="py-1.5 pr-2 font-semibold">Reserves total</th>
              </tr>
            </thead>
            <tbody>
              {report.reserves.map((r, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{r.department}</td>
                  <td className="py-1.5 pr-2">{r.teacherCount}</td>
                  <td className="py-1.5 pr-2">{r.demandMin}</td>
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
      </section>

      {report.splits.length > 0 && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Classes that must split into sections</h2>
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
        </section>
      )}

      <p className="mt-6 text-xs text-slate-400">
        Report generated {new Date(report.generatedAt).toLocaleString()}. Change data or
        settings and revisit this page to re-check.
      </p>
    </main>
  );
}
