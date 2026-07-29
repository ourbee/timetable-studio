/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Settings: the time grid (days, periods, breaks) and general scheduling
// options. Saved as two JSON documents: "time_grid" and "general".

import { useEffect, useState } from "react";
import {
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
} from "@/lib/model/types";
import { loadData, saveData } from "@/lib/client/api";

const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function SettingsPage() {
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [general, setGeneral] = useState<GeneralSettings | null>(null);
  const [hasBreaks, setHasBreaks] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void (async () => {
      const g = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
      const gen = (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
      setGrid(g);
      setGeneral(gen);
      setHasBreaks(g.days.some((d) => d.breakPeriods.length > 0));
    })();
  }, []);

  if (!grid || !general) {
    return <main className="mx-auto max-w-3xl px-6 py-12 text-slate-500">Loading…</main>;
  }

  function updateDay(i: number, patch: Partial<TimeGrid["days"][number]>) {
    setGrid((g) => {
      if (!g) return g;
      const days = g.days.map((d, j) => (j === i ? { ...d, ...patch } : d));
      return { ...g, days };
    });
  }

  async function save() {
    setMessage("Saving…");
    const cleaned: TimeGrid = {
      ...grid!,
      days: grid!.days.map((d) => ({
        ...d,
        breakPeriods: hasBreaks
          ? d.breakPeriods.filter((p) => p >= 1 && p <= d.periods)
          : [],
      })),
    };
    const r1 = await saveData("time_grid", cleaned);
    const r2 = await saveData("general", general);
    if (r1.ok && r2.ok) setMessage("Settings saved ✓");
    else setMessage(r1.error || r2.error || "Could not save.");
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <p className="mt-1 text-slate-600">
        The weekly grid your timetable lives on, and college-wide scheduling rules.
      </p>

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Working days &amp; periods</h2>
        <p className="mt-1 text-sm text-slate-600">
          Tick the days your college works and set how many periods each day has.
        </p>

        <div className="mt-4 space-y-2">
          {grid.days.map((d, i) => (
            <div key={d.name} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
              <label className="flex w-32 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={d.enabled}
                  onChange={(e) => updateDay(i, { enabled: e.target.checked })}
                  className="h-4 w-4 accent-indigo-600"
                />
                {d.name}
              </label>
              {d.enabled && (
                <>
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    Periods:
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={d.periods}
                      onChange={(e) => updateDay(i, { periods: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })}
                      className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                    />
                  </label>
                  {hasBreaks && (
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      Break after period:
                      <input
                        type="number"
                        min={0}
                        max={d.periods}
                        value={d.breakPeriods[0] ?? 0}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          updateDay(i, { breakPeriods: v >= 1 ? [v] : [] });
                        }}
                        className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                        title="0 = no break on this day. The break occupies its own period slot."
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Length of one period:
            <input
              type="number"
              min={30}
              max={120}
              step={5}
              value={grid.periodMinutes}
              onChange={(e) => setGrid({ ...grid, periodMinutes: Number(e.target.value) || 60 })}
              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
            />
            minutes
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={hasBreaks}
              onChange={(e) => setHasBreaks(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            College has a recess / lunch break
          </label>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Semesters running together</h2>
        <p className="mt-1 text-sm text-slate-600">
          Tick every semester currently in session — they share teachers and rooms, so
          the app schedules them as one problem. (Typically the four odd semesters
          July–December, the four even ones January–June.)
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          {ALL_SEMESTERS.map((s) => (
            <label
              key={s}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${
                general.semestersRunning.includes(s)
                  ? "border-indigo-400 bg-indigo-50 text-indigo-800"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              <input
                type="checkbox"
                checked={general.semestersRunning.includes(s)}
                onChange={(e) => {
                  const set = new Set(general.semestersRunning);
                  if (e.target.checked) set.add(s);
                  else set.delete(s);
                  setGeneral({ ...general, semestersRunning: [...set].sort((a, b) => a - b) });
                }}
                className="h-4 w-4 accent-indigo-600"
              />
              Sem {s}
            </label>
          ))}
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Scheduling rules</h2>
        <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={general.onePaperSessionPerDay}
            onChange={(e) => setGeneral({ ...general, onePaperSessionPerDay: e.target.checked })}
            className="mt-0.5 h-4 w-4 accent-indigo-600"
          />
          <span>
            <span className="font-medium">At most one session of a paper per day.</span>{" "}
            Keeps a paper spread across the week. Untick if your institution allows the
            same paper twice in a day.
          </span>
        </label>
      </section>

      <div className="mt-6 flex items-center gap-4">
        <button
          onClick={save}
          className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Save settings
        </button>
        {message && <span className="text-sm text-slate-600">{message}</span>}
      </div>
    </main>
  );
}
