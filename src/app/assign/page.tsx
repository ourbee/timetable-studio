/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Stage 6: the Department Assignment view.
//
// The master timetable gives each department its slots; here a department
// types teacher initials into those slots. Everything is validated live:
// unknown initials, off-days, double-booking, too many classes in a row,
// weekly maximums, and each teacher's CAS minimum progress.

import { useEffect, useMemo, useState } from "react";
import {
  Datasets,
  DATASET_KEYS,
  TeacherRow,
  TimeGrid,
  defaultTimeGrid,
  normName,
} from "@/lib/model/types";
import type {
  AssignmentsDoc,
  Placement,
  Section,
  TimetableDraft,
} from "@/lib/solver/types";
import { loadData, saveData } from "@/lib/client/api";
import TimetableGrid, {
  Orientation,
  OrientationToggle,
} from "@/components/TimetableGrid";

const keyOf = (p: { sectionId: string; session: number }) =>
  `${p.sectionId}#${p.session}`;

// section ids themselves contain "#", so take everything before the LAST one
const sectionIdOf = (key: string) => key.slice(0, key.lastIndexOf("#"));

type CellItem = {
  pl: Placement;
  section: Section;
  isStart: boolean;
  key: string;
};

type Issue = { severity: "error" | "warning"; keys: string[]; text: string };

export default function AssignPage() {
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [data, setData] = useState<Datasets | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [missing, setMissing] = useState(false);

  const [dept, setDept] = useState("");
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [maxConsecutive, setMaxConsecutive] = useState(3);
  const [orientation, setOrientation] = useState<Orientation>("days-across");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void (async () => {
      const g = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
      const d = {} as Datasets;
      for (const key of DATASET_KEYS) {
        (d as unknown as Record<string, unknown[]>)[key] =
          (await loadData<unknown[]>(`dataset:${key}`)) ?? [];
      }
      const dr = await loadData<TimetableDraft>("timetable:draft");
      if (!dr) {
        setMissing(true);
        return;
      }
      const doc = await loadData<AssignmentsDoc>("timetable:assignments");
      setGrid(g);
      setData(d);
      setDraft(dr);
      if (doc) {
        setAssignments(doc.teachers ?? {});
        setMaxConsecutive(doc.maxConsecutive ?? 3);
      }
    })();
  }, []);

  /* ---------- derived ---------- */

  const sectionById = useMemo(
    () => new Map((draft?.sections ?? []).map((s) => [s.id, s])),
    [draft]
  );

  const departments = useMemo(
    () => [...new Set((draft?.sections ?? []).map((s) => s.department))].sort(),
    [draft]
  );
  const shownDept = departments.includes(dept) ? dept : (departments[0] ?? "");

  const teacherByInitials = useMemo(() => {
    const m = new Map<string, TeacherRow>();
    (data?.teachers ?? []).forEach((t) => m.set(normName(t.initials), t));
    return m;
  }, [data]);

  const deptTeachers = useMemo(
    () =>
      (data?.teachers ?? []).filter(
        (t) => normName(t.department) === normName(shownDept)
      ),
    [data, shownDept]
  );

  // this department's placed sessions
  const deptPlacements = useMemo(
    () =>
      (draft?.placements ?? []).filter(
        (p) => sectionById.get(p.sectionId)?.department === shownDept
      ),
    [draft, sectionById, shownDept]
  );

  const cells = useMemo(() => {
    const out = new Map<string, CellItem[]>();
    deptPlacements.forEach((p) => {
      const s = sectionById.get(p.sectionId);
      if (!s) return;
      for (let k = 0; k < s.periodsPerSession; k++) {
        const cellKey = `${p.day}|${p.period + k}`;
        const list = out.get(cellKey) ?? [];
        list.push({ pl: p, section: s, isStart: k === 0, key: keyOf(p) });
        out.set(cellKey, list);
      }
    });
    return out;
  }, [deptPlacements, sectionById]);

  /* ---------- live validation (across ALL departments) ---------- */

  const { issues, issueByKey, weeklyCount } = useMemo(() => {
    const issues: Issue[] = [];
    const weeklyCount = new Map<string, number>(); // teacher initials (norm) → classes/week
    // teacher → day → set of periods, plus what they teach there
    const busy = new Map<string, Map<string, Map<number, string>>>();

    const placementByKey = new Map(
      (draft?.placements ?? []).map((p) => [keyOf(p), p])
    );

    Object.entries(assignments).forEach(([key, raw]) => {
      const pl = placementByKey.get(key);
      const section = sectionById.get(sectionIdOf(key));
      if (!pl || !section || !raw.trim()) return; // stale or empty entry

      const initialsList = raw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);

      initialsList.forEach((ini) => {
        const t = teacherByInitials.get(normName(ini));
        if (!t) {
          issues.push({
            severity: "error",
            keys: [key],
            text: `No teacher with initials “${ini}” exists (check the Teachers table).`,
          });
          return;
        }
        if (normName(t.department) !== normName(section.department)) {
          issues.push({
            severity: "warning",
            keys: [key],
            text: `${t.initials} belongs to ${t.department}, but “${section.label}” is a ${section.department} class.`,
          });
        }
        if (normName(t.offDay) === normName(pl.day)) {
          issues.push({
            severity: "error",
            keys: [key],
            text: `${t.initials} (${t.name}) has ${t.offDay} off, but is given “${section.label}” on ${pl.day}.`,
          });
        }
        weeklyCount.set(normName(t.initials), (weeklyCount.get(normName(t.initials)) ?? 0) + 1);

        const days = busy.get(normName(t.initials)) ?? new Map<string, Map<number, string>>();
        const periods = days.get(pl.day) ?? new Map<number, string>();
        for (let k = 0; k < section.periodsPerSession; k++) {
          const p = pl.period + k;
          const otherKey = periods.get(p);
          if (otherKey && otherKey !== key) {
            const other = sectionById.get(sectionIdOf(otherKey));
            issues.push({
              severity: "error",
              keys: [key, otherKey],
              text: `${t.initials} is double-booked on ${pl.day} P${p}: “${section.label}” and “${other?.label ?? "another class"}” at the same time.`,
            });
          }
          periods.set(p, key);
        }
        days.set(pl.day, periods);
        busy.set(normName(t.initials), days);
      });
    });

    // weekly maximum + consecutive runs, per teacher
    busy.forEach((days, ini) => {
      const t = teacherByInitials.get(ini);
      if (!t) return;
      const total = weeklyCount.get(ini) ?? 0;
      if (t.maxPerWeek > 0 && total > t.maxPerWeek) {
        issues.push({
          severity: "error",
          keys: [],
          text: `${t.initials} (${t.name}) now has ${total} classes this week — above their maximum of ${t.maxPerWeek}.`,
        });
      }
      days.forEach((periods, day) => {
        const sorted = [...periods.keys()].sort((a, b) => a - b);
        let run = 1;
        let longest = 1;
        for (let i = 1; i < sorted.length; i++) {
          run = sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
          longest = Math.max(longest, run);
        }
        if (longest > maxConsecutive) {
          issues.push({
            severity: "warning",
            keys: [...new Set(periods.values())],
            text: `${t.initials} (${t.name}) teaches ${longest} classes in a row on ${day} (your limit is ${maxConsecutive}).`,
          });
        }
      });
    });

    const issueByKey = new Map<string, "error" | "warning">();
    issues.forEach((iss) =>
      iss.keys.forEach((k) => {
        if (iss.severity === "error" || !issueByKey.has(k)) issueByKey.set(k, iss.severity);
      })
    );
    return { issues, issueByKey, weeklyCount };
  }, [assignments, draft, sectionById, teacherByInitials, maxConsecutive]);

  const deptAssigned = deptPlacements.filter((p) => assignments[keyOf(p)]?.trim()).length;

  /* ---------- actions ---------- */

  function setInitials(key: string, value: string) {
    setAssignments((a) => ({ ...a, [key]: value }));
    setDirty(true);
    setMessage("");
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      // keep only entries that still point at a placed session
      const valid = new Set(draft.placements.map(keyOf));
      const teachers: Record<string, string> = {};
      Object.entries(assignments).forEach(([k, v]) => {
        if (valid.has(k) && v.trim()) teachers[k] = v.trim();
      });
      const r = await saveData("timetable:assignments", {
        maxConsecutive,
        teachers,
      } satisfies AssignmentsDoc);
      setMessage(r.ok ? "Assignments saved." : `Not saved: ${r.error}`);
      if (r.ok) setDirty(false);
    } finally {
      setSaving(false);
    }
  }

  /* ---------- render ---------- */

  if (missing) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Assign Teachers</h1>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          There is no draft timetable yet — generate one on the Generate page first.
        </p>
      </main>
    );
  }

  if (!draft || !grid || !data) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Assign Teachers</h1>
        <p className="mt-4 text-slate-500">Loading…</p>
      </main>
    );
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Assign Teachers</h1>
      <p className="mt-1 text-slate-600">
        The master timetable gives each department its slots. Pick your department,
        then type teacher initials into each class. Problems are flagged the moment
        you type them.
      </p>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Department:</span>
            <select
              value={shownDept}
              onChange={(e) => setDept(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5"
            >
              {departments.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-slate-600">Warn beyond</span>
            <input
              type="number"
              min={1}
              max={8}
              value={maxConsecutive}
              onChange={(e) => {
                setMaxConsecutive(Math.max(1, Number(e.target.value) || 1));
                setDirty(true);
              }}
              className="w-16 rounded-lg border border-slate-300 px-2 py-1.5"
            />
            <span className="text-slate-600">classes in a row</span>
          </label>
          <OrientationToggle value={orientation} onChange={setOrientation} />
          <span className="grow" />
          <span className="text-sm text-slate-600">
            {deptAssigned} of {deptPlacements.length} classes assigned
          </span>
          <button
            onClick={() => void save()}
            disabled={!dirty || saving}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {saving ? "Saving…" : dirty ? "Save assignments" : "Saved ✓"}
          </button>
        </div>
        {message && <p className="mt-2 text-sm text-slate-600">{message}</p>}

        <datalist id="dept-teacher-initials">
          {deptTeachers.map((t) => (
            <option key={t.initials} value={t.initials}>
              {t.name}
            </option>
          ))}
        </datalist>

        <div className="mt-4">
          <TimetableGrid
            grid={grid}
            orientation={orientation}
            items={cells}
            renderItem={(item) =>
              item.isStart ? (
                <span
                  className={`mb-1 block rounded border px-1.5 py-1 ${
                    issueByKey.get(item.key) === "error"
                      ? "border-red-400 bg-red-50"
                      : issueByKey.get(item.key) === "warning"
                        ? "border-amber-400 bg-amber-50"
                        : "border-indigo-100 bg-indigo-50"
                  }`}
                >
                  <span className="block text-indigo-900">
                    {item.section.label} · {item.pl.room}
                  </span>
                  <input
                    value={assignments[item.key] ?? ""}
                    onChange={(e) => setInitials(item.key, e.target.value)}
                    placeholder="initials"
                    list="dept-teacher-initials"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono uppercase"
                  />
                </span>
              ) : (
                <span className="mb-1 block rounded bg-indigo-50/60 px-1.5 py-1 italic text-indigo-400">
                  ↳ {item.section.label} (contd.)
                </span>
              )
            }
          />
        </div>

        {(errors.length > 0 || warnings.length > 0) && (
          <div className="mt-4 space-y-2 text-sm">
            {errors.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-red-50 p-3 text-red-800">
                {errors.map((i, k) => (
                  <li key={k}>✕ {i.text}</li>
                ))}
              </ul>
            )}
            {warnings.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-amber-800">
                {warnings.map((i, k) => (
                  <li key={k}>⚠ {i.text}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* per-teacher CAS summary */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">{shownDept} teachers — weekly counts</h2>
        <p className="mt-1 text-sm text-slate-600">
          Each assigned class counts once (a double period is one class). CAS minimums
          must be met; maximums must not be crossed.
        </p>
        {deptTeachers.length === 0 ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            No teachers entered for {shownDept} — add them on the View &amp; Edit page.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="px-2 py-1.5">Initials</th>
                  <th className="px-2 py-1.5">Name</th>
                  <th className="px-2 py-1.5">Off-day</th>
                  <th className="px-2 py-1.5 text-right">Assigned</th>
                  <th className="px-2 py-1.5 text-right">CAS min</th>
                  <th className="px-2 py-1.5 text-right">Max</th>
                  <th className="px-2 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {deptTeachers.map((t) => {
                  const n = weeklyCount.get(normName(t.initials)) ?? 0;
                  const status =
                    t.maxPerWeek > 0 && n > t.maxPerWeek ? (
                      <span className="font-medium text-red-700">
                        {n - t.maxPerWeek} over the maximum
                      </span>
                    ) : n < t.casMinPerWeek ? (
                      <span className="font-medium text-amber-700">
                        needs {t.casMinPerWeek - n} more for CAS
                      </span>
                    ) : (
                      <span className="font-medium text-emerald-700">✓ CAS met</span>
                    );
                  return (
                    <tr key={t.initials} className="border-b border-slate-100">
                      <td className="px-2 py-1.5 font-mono">{t.initials}</td>
                      <td className="px-2 py-1.5">{t.name}</td>
                      <td className="px-2 py-1.5">{t.offDay || "—"}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{n}</td>
                      <td className="px-2 py-1.5 text-right">{t.casMinPerWeek}</td>
                      <td className="px-2 py-1.5 text-right">{t.maxPerWeek}</td>
                      <td className="px-2 py-1.5">{status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
