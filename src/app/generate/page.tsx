"use client";

// Generate: build the section plan from stored data, run the solver, show
// the draft master timetable in cohort / department / room views, and save
// it as "timetable:draft" (the editor stage will pick it up from there).

import { useEffect, useMemo, useState } from "react";
import {
  DATASET_KEYS,
  Datasets,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
  normName,
} from "@/lib/model/types";
import type { PlanResult } from "@/lib/solver/plan";
import type { TimetableDraft } from "@/lib/solver/types";
import { loadData, saveData } from "@/lib/client/api";

type ViewKind = "cohort" | "department" | "room";

export default function GeneratePage() {
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [empty, setEmpty] = useState(false);
  const [viewKind, setViewKind] = useState<ViewKind>("cohort");
  const [entity, setEntity] = useState("");

  useEffect(() => {
    void (async () => {
      const g = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
      const general =
        (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
      const data = {} as Datasets;
      for (const key of DATASET_KEYS) {
        (data as unknown as Record<string, unknown[]>)[key] =
          (await loadData<unknown[]>(`dataset:${key}`)) ?? [];
      }
      if (data.combinations.length === 0 || data.papers.length === 0) {
        setEmpty(true);
        return;
      }
      const { buildPlan } = await import("@/lib/solver/plan");
      setGrid(g);
      setPlan(buildPlan(data, g, general));
      const saved = await loadData<TimetableDraft>("timetable:draft");
      if (saved) setDraft(saved);
    })();
  }, []);

  async function generate() {
    if (!plan) return;
    setBusy(true);
    setMessage("Solving…");
    // brief pause so the button state paints before the solver runs
    await new Promise((r) => setTimeout(r, 30));
    try {
      const { solve } = await import("@/lib/solver/engine");
      const result = solve(plan.input, { restarts: 6, seed: Date.now() % 100000 });
      const newDraft: TimetableDraft = {
        generatedAt: new Date().toISOString(),
        sections: plan.sections,
        placements: result.placements,
        unplaced: result.unplaced,
        softScore: result.softScore,
        planWarnings: plan.warnings,
      };
      setDraft(newDraft);
      const r = await saveData("timetable:draft", newDraft);
      setMessage(
        r.ok
          ? `Draft generated and saved (${result.elapsedMs} ms).`
          : `Draft generated — but not saved: ${r.error}`
      );
    } finally {
      setBusy(false);
    }
  }

  /* ---------- view data ---------- */

  const entities = useMemo(() => {
    if (!draft) return [];
    if (viewKind === "room") {
      return [...new Set(draft.placements.map((p) => p.room))].sort();
    }
    if (viewKind === "department") {
      return [...new Set(draft.sections.map((s) => s.department))].sort();
    }
    const set = new Map<string, string>();
    draft.sections.forEach((s) =>
      s.claims.forEach((c) =>
        set.set(`${c.semester}|${normName(c.major)}`, `Sem ${c.semester} · ${c.major}`)
      )
    );
    return [...set.values()].sort();
  }, [draft, viewKind]);

  // derive the shown entity instead of syncing state (falls back to first)
  const shownEntity = entities.includes(entity) ? entity : (entities[0] ?? "");

  const cells = useMemo(() => {
    if (!draft || !grid || !shownEntity) return new Map<string, string[]>();
    const out = new Map<string, string[]>();
    const secById = new Map(draft.sections.map((s) => [s.id, s]));
    draft.placements.forEach((p) => {
      const s = secById.get(p.sectionId);
      if (!s) return;
      let match = false;
      let text = "";
      if (viewKind === "room") {
        match = p.room === shownEntity;
        text = `${s.label} · ${s.department}`;
      } else if (viewKind === "department") {
        match = s.department === shownEntity;
        text = `${s.label} · ${p.room}`;
      } else {
        match = s.claims.some((c) => `Sem ${c.semester} · ${c.major}` === shownEntity);
        const claim = s.claims.find((c) => `Sem ${c.semester} · ${c.major}` === shownEntity);
        const opt = claim && s.claims.length > 0 ? ` (${claim.component}: ${claim.option})` : "";
        text = `${s.label}${opt} · ${p.room}`;
      }
      if (!match) return;
      for (let k = 0; k < s.periodsPerSession; k++) {
        const key = `${p.day}|${p.period + k}`;
        const list = out.get(key) ?? [];
        list.push(text);
        out.set(key, list);
      }
    });
    return out;
  }, [draft, grid, shownEntity, viewKind]);

  const enabledDays = grid?.days.filter((d) => d.enabled) ?? [];
  const maxPeriods = Math.max(0, ...enabledDays.map((d) => d.periods));

  /* ---------- render ---------- */

  if (empty) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Generate Timetable</h1>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No data yet — load your workbook (or the sample) on the Import &amp; Data page
          first.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Generate Timetable</h1>
      <p className="mt-1 text-slate-600">
        The solver plans sections from your structure, then places every session into a
        clash-free (day, period, room) — allocated to departments.
      </p>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {!plan ? (
          <p className="text-slate-500">Preparing section plan…</p>
        ) : (
          <>
            <p className="text-sm text-slate-700">
              Section plan: <span className="font-semibold">{plan.sections.length} sections</span>,{" "}
              <span className="font-semibold">
                {plan.sections.reduce((s, x) => s + x.sessionsPerWeek, 0)} sessions/week
              </span>{" "}
              across semester(s) {plan.semestersPlanned.join(", ") || "—"}. Shared classes are
              merged wherever a room allows; oversize groups are split automatically.
            </p>
            {plan.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                {plan.warnings.slice(0, 8).map((w, i) => (
                  <li key={i}>⚠ {w}</li>
                ))}
                {plan.warnings.length > 8 && <li>…and {plan.warnings.length - 8} more.</li>}
              </ul>
            )}
            <div className="mt-4 flex items-center gap-3">
              <button
                onClick={generate}
                disabled={busy}
                className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busy ? "Solving…" : draft ? "Re-generate draft" : "Generate draft timetable"}
              </button>
              {message && <span className="text-sm text-slate-600">{message}</span>}
            </div>
          </>
        )}
      </section>

      {draft && (
        <>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-4">
              <p className="text-sm">
                <span className="font-semibold text-emerald-700">
                  {draft.placements.length} sessions placed
                </span>
                {draft.unplaced.length > 0 ? (
                  <span className="font-semibold text-red-700">
                    {" "}
                    · {draft.unplaced.length} could not be placed
                  </span>
                ) : (
                  <span className="text-slate-500"> · nothing left over</span>
                )}
                <span className="text-slate-500">
                  {" "}
                  · preference score {draft.softScore} (lower is calmer) · generated{" "}
                  {new Date(draft.generatedAt).toLocaleString()}
                </span>
              </p>
            </div>
            {draft.unplaced.length > 0 && (
              <ul className="mt-3 space-y-1 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {draft.unplaced.slice(0, 6).map((u, i) => {
                  const s = draft.sections.find((x) => x.id === u.sectionId);
                  const top = Object.entries(u.reasons).sort((a, b) => b[1] - a[1])[0];
                  return (
                    <li key={i}>
                      ✕ {s?.label ?? u.sectionId}: mostly because {top?.[0] ?? "no slot fits"} (
                      {top?.[1] ?? 0} of the slots).
                    </li>
                  );
                })}
                {draft.unplaced.length > 6 && <li>…and {draft.unplaced.length - 6} more.</li>}
              </ul>
            )}
          </section>

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold">View:</h2>
              {(["cohort", "department", "room"] as ViewKind[]).map((k) => (
                <button
                  key={k}
                  onClick={() => setViewKind(k)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium capitalize ${
                    viewKind === k
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {k}
                </button>
              ))}
              <select
                value={shownEntity}
                onChange={(e) => setEntity(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {entities.map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="border border-slate-200 bg-slate-50 px-2 py-1.5 text-left text-slate-500">
                      Period
                    </th>
                    {enabledDays.map((d) => (
                      <th
                        key={d.name}
                        className="border border-slate-200 bg-slate-50 px-2 py-1.5 text-slate-700"
                      >
                        {d.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: maxPeriods }, (_, i) => i + 1).map((period) => (
                    <tr key={period}>
                      <td className="border border-slate-200 bg-slate-50 px-2 py-1.5 font-semibold text-slate-500">
                        P{period}
                      </td>
                      {enabledDays.map((d) => {
                        const isBreak = d.breakPeriods.includes(period);
                        const beyond = period > d.periods;
                        const items = cells.get(`${d.name}|${period}`) ?? [];
                        return (
                          <td
                            key={d.name}
                            className={`border border-slate-200 px-2 py-1.5 align-top ${
                              beyond ? "bg-slate-100" : isBreak ? "bg-amber-50" : ""
                            }`}
                          >
                            {isBreak
                              ? "Break"
                              : items.map((t, j) => (
                                  <div
                                    key={j}
                                    className="mb-1 rounded bg-indigo-50 px-1.5 py-1 text-indigo-900"
                                  >
                                    {t}
                                  </div>
                                ))}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Cohort view can show two classes side by side when they are alternative
              options (different students of the same cohort).
            </p>
          </section>
        </>
      )}
    </main>
  );
}
