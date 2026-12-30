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
import { suggestedBreak } from "@/lib/model/breaks";
import { loadData, saveData } from "@/lib/client/api";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { ActionBar, Page, btnPrimary, card } from "@/components/ui";

const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function SettingsPage() {
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [general, setGeneral] = useState<GeneralSettings | null>(null);
  const [hasBreaks, setHasBreaks] = useState(false);
  const [breaksVary, setBreaksVary] = useState(false);
  const [message, setMessage] = useState("");
  // what is on disk, so "unsaved" always means a real difference
  const [saved, setSaved] = useState("");

  useEffect(() => {
    void (async () => {
      const g = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
      const gen = (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
      setGrid(g);
      setGeneral(gen);
      const vary = Object.keys(g.semesterBreaks ?? {}).length > 0;
      const breaks = vary || g.days.some((d) => d.breakPeriods.length > 0);
      setHasBreaks(breaks);
      setBreaksVary(vary);
      setSaved(JSON.stringify([g, gen, breaks, vary]));
    })();
  }, []);

  const dirty = grid !== null && JSON.stringify([grid, general, hasBreaks, breaksVary]) !== saved;
  useUnsavedGuard(dirty);

  if (!grid || !general) return <Page title="Set your week" />;

  const longestDay = Math.max(1, ...grid.days.filter((d) => d.enabled).map((d) => d.periods));

  function toggleBreaks(on: boolean) {
    setHasBreaks(on);
    // start from a sensible lunch period rather than a row of empty boxes
    if (on)
      setGrid((g) =>
        g && g.days.every((d) => d.breakPeriods.length === 0)
          ? { ...g, days: g.days.map((d) => ({ ...d, breakPeriods: suggestedBreak(g, d) })) }
          : g
      );
  }

  function setSemesterBreak(sem: number, value: string) {
    setGrid((g) => {
      if (!g) return g;
      const own = { ...g.semesterBreaks };
      if (value === "") delete own[sem];
      else own[sem] = Number(value);
      return { ...g, semesterBreaks: Object.keys(own).length > 0 ? own : undefined };
    });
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
    // keep only what is switched on and still makes sense
    const own = Object.fromEntries(
      Object.entries(grid!.semesterBreaks ?? {}).filter(
        ([sem, p]) =>
          hasBreaks && breaksVary && general!.semestersRunning.includes(Number(sem)) && p <= longestDay
      )
    );
    const vary = Object.keys(own).length > 0;
    const cleaned: TimeGrid = {
      ...grid!,
      days: grid!.days.map((d) => ({
        ...d,
        breakPeriods: hasBreaks
          ? d.breakPeriods.filter((p) => p >= 1 && p <= d.periods)
          : [],
      })),
      semesterBreaks: vary ? own : undefined,
    };
    const r1 = await saveData("time_grid", cleaned);
    const r2 = await saveData("general", general);
    if (r1.ok && r2.ok) {
      setMessage("");
      setGrid(cleaned);
      setBreaksVary(vary);
      setSaved(JSON.stringify([cleaned, general, hasBreaks, vary]));
    }
    else setMessage(r1.error || r2.error || "Could not save.");
  }

  return (
    <Page title="Set your week" intro="The weekly grid your timetable lives on, and the rules for the whole college.">
      <ActionBar>
        <button onClick={() => void save()} disabled={!dirty} className={btnPrimary}>
          {dirty ? "Save settings" : "Saved ✓"}
        </button>
        {message && <span className="text-sm text-slate-700">{message}</span>}
      </ActionBar>

      <section className={`${card} mt-4`}>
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
                      Break falls in:
                      <select
                        value={d.breakPeriods[0] ?? 0}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          updateDay(i, { breakPeriods: v >= 1 ? [v] : [] });
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                      >
                        <option value={0}>no break</option>
                        {Array.from({ length: d.periods }, (_, k) => (
                          <option key={k} value={k + 1}>
                            period {k + 1}
                          </option>
                        ))}
                      </select>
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
              onChange={(e) => toggleBreaks(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            College has a recess / lunch break
          </label>
        </div>
        {hasBreaks && (
          <p className="mt-2 text-sm text-slate-600">
            No class is placed in the break. It takes up a whole period: with 7 periods and a break in period 4,
            that day has 6 teaching periods.
          </p>
        )}
        {hasBreaks && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={breaksVary}
                onChange={(e) => setBreaksVary(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
              Some semesters have their break at a different time
            </label>
            {breaksVary && (
              <>
                <div className="mt-3 flex flex-wrap gap-3">
                  {general.semestersRunning.map((s) => (
                    <label
                      key={s}
                      className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm font-medium"
                    >
                      Sem {s}
                      <select
                        value={grid.semesterBreaks?.[s] ?? ""}
                        onChange={(e) => setSemesterBreak(s, e.target.value)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal"
                      >
                        <option value="">same as the college</option>
                        {Array.from({ length: longestDay }, (_, k) => (
                          <option key={k} value={k + 1}>
                            period {k + 1}
                          </option>
                        ))}
                        <option value={0}>no break</option>
                      </select>
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  A semester&rsquo;s own break applies on every working day and replaces the college&rsquo;s. Other
                  semesters may have classes then, so teachers who take several semesters may miss it.
                </p>
              </>
            )}
          </div>
        )}
      </section>

      <section className={`${card} mt-4`}>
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

      <section className={`${card} mt-4`}>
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

    </Page>
  );
}
