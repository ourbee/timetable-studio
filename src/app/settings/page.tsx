/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Settings: the time grid (days, periods, breaks) and general scheduling
// options. Saved as two JSON documents: "time_grid" and "general".

import { useEffect, useState } from "react";
import {
  DEFAULT_IN_ROW,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
} from "@/lib/model/types";
import { suggestedBreak } from "@/lib/model/breaks";
import { periodTime, shortBreakAfter } from "@/lib/model/times";
import { loadData, saveData } from "@/lib/client/api";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { BottomBar, Page, btnPrimary, btnSecondary, card } from "@/components/ui";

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

  // "Saved ✓" goes at the next change, or by itself after a moment
  useEffect(() => {
    if (message !== "Saved ✓") return;
    const timer = setTimeout(() => setMessage(""), 3000);
    return () => clearTimeout(timer);
  }, [message]);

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
    const shortBreaks = (grid!.shortBreaks ?? []).filter((b) => b.minutes > 0 && b.after < longestDay);
    const cleaned: TimeGrid = {
      ...grid!,
      days: grid!.days.map((d) => ({
        ...d,
        breakPeriods: hasBreaks
          ? d.breakPeriods.filter((p) => p >= 1 && p <= d.periods)
          : [],
      })),
      semesterBreaks: vary ? own : undefined,
      dayStart: grid!.dayStart || undefined,
      shortBreaks: shortBreaks.length > 0 ? shortBreaks : undefined,
    };
    const r1 = await saveData("time_grid", cleaned);
    const r2 = await saveData("general", general);
    if (r1.ok && r2.ok) {
      setMessage("Saved ✓");
      setGrid(cleaned);
      setBreaksVary(vary);
      setSaved(JSON.stringify([cleaned, general, hasBreaks, vary]));
    }
    else setMessage(r1.error || r2.error || "Could not save.");
  }

  return (
    <Page title="Set your week" intro="The weekly grid your timetable lives on, and the rules for the whole college.">
      <section className={`${card} mt-5`}>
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
        <h2 className="text-lg font-semibold">Clock times</h2>
        <p className="mt-1 text-sm text-slate-600">
          Optional. Give the start of the day and every period shows its time, on screen and in print.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-6 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            Period 1 starts at
            <input
              type="time"
              value={grid.dayStart ?? ""}
              onChange={(e) => setGrid({ ...grid, dayStart: e.target.value || undefined })}
              className="rounded-md border border-slate-300 px-2 py-1 text-sm"
            />
          </label>
          <button
            onClick={() =>
              setGrid({
                ...grid,
                shortBreaks: [...(grid.shortBreaks ?? []), { after: Math.ceil(longestDay / 2), minutes: 15 }],
              })
            }
            className={btnSecondary}
          >
            + Add a short break
          </button>
        </div>
        {(grid.shortBreaks ?? []).map((b, i) => {
          const change = (patch: Partial<typeof b>) =>
            setGrid({
              ...grid,
              shortBreaks: grid.shortBreaks!.map((x, j) => (j === i ? { ...x, ...patch } : x)),
            });
          return (
            <div key={i} className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <input
                type="number"
                aria-label="Length of the short break in minutes"
                min={5}
                max={60}
                step={5}
                value={b.minutes}
                onChange={(e) => change({ minutes: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
                className="w-16 rounded-md border border-slate-300 px-2 py-1"
              />
              minutes after
              <select
                aria-label="Short break after"
                value={b.after}
                onChange={(e) => change({ after: Number(e.target.value) })}
                className="rounded-md border border-slate-300 bg-white px-2 py-1"
              >
                {Array.from({ length: Math.max(longestDay - 1, b.after) }, (_, k) => (
                  <option key={k} value={k + 1}>
                    period {k + 1}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  const left = grid.shortBreaks!.filter((_, j) => j !== i);
                  setGrid({ ...grid, shortBreaks: left.length > 0 ? left : undefined });
                }}
                className="rounded px-2 py-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
              >
                Remove
              </button>
            </div>
          );
        })}
        {grid.dayStart && (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            {Array.from({ length: longestDay }, (_, k) => k + 1)
              .map((p) => {
                const pause = p < longestDay && shortBreakAfter(grid, p);
                return `P${p} ${periodTime(grid, p)}${pause ? ` · break ${pause}` : ""}`;
              })
              .join(" · ")}
          </p>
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
        <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={general.avoidLongGaps ?? true}
            onChange={(e) => setGeneral({ ...general, avoidLongGaps: e.target.checked ? undefined : false })}
            className="mt-0.5 h-4 w-4 accent-indigo-600"
          />
          <span>
            <span className="font-medium">Avoid long gaps in a student&rsquo;s day.</span>{" "}
            Tries hard not to leave students waiting several periods between two classes, whichever Minor,
            IDC or other option they chose. Short gaps are always kept few.
          </span>
        </label>
        <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={general.deptsAllot ?? false}
            onChange={(e) => setGeneral({ ...general, deptsAllot: e.target.checked || undefined })}
            className="mt-0.5 h-4 w-4 accent-indigo-600"
          />
          <span>
            <span className="font-medium">Departments allot their own teachers.</span>{" "}
            The app gives classes to departments and stops there. It still keeps students, rooms and departments
            free of clashes, and checks each department&rsquo;s minimum classes and CAS minimums. It ignores who
            teaches which paper, and daily and in-a-row limits.
          </span>
        </label>
        {!general.deptsAllot && (
          <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span className="font-medium">A teacher takes at most</span>
            <input
              type="number"
              min={1}
              max={12}
              value={general.maxInRow ?? DEFAULT_IN_ROW}
              onChange={(e) => {
                const n = Math.max(1, Math.min(12, Number(e.target.value) || 1));
                setGeneral({ ...general, maxInRow: n === DEFAULT_IN_ROW ? undefined : n });
              }}
              className="w-16 rounded-md border border-slate-300 px-2 py-1"
            />
            <span className="font-medium">classes in a row.</span> Set exceptions for single teachers under Data → Teachers.
          </label>
        )}
      </section>

      <section className={`${card} mt-4`}>
        <h2 className="text-lg font-semibold">On printouts</h2>
        <p className="mt-1 text-sm text-slate-600">Optional. Shown at the top of every exported timetable.</p>
        <div className="mt-3 flex flex-wrap gap-6 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            College name
            <input
              type="text"
              value={general.collegeName ?? ""}
              onChange={(e) => setGeneral({ ...general, collegeName: e.target.value || undefined })}
              className="w-72 rounded-md border border-slate-300 px-2 py-1"
            />
          </label>
          <label className="flex items-center gap-2">
            In effect from
            <input
              type="date"
              value={general.startDate ?? ""}
              onChange={(e) => setGeneral({ ...general, startDate: e.target.value || undefined })}
              className="rounded-md border border-slate-300 px-2 py-1"
            />
          </label>
        </div>
      </section>

      {(dirty || message) && (
        <BottomBar>
          {dirty && (
            <button onClick={() => void save()} className={btnPrimary}>
              Save settings
            </button>
          )}
          <span role="status" className="text-sm text-slate-700">
            {dirty && (!message || message === "Saved ✓") ? "You have unsaved changes." : message}
          </span>
        </BottomBar>
      )}
    </Page>
  );
}
