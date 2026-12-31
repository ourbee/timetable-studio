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
import Link from "next/link";
import {
  Datasets,
  DATASET_KEYS,
  TeacherRow,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
  normName,
} from "@/lib/model/types";
import type {
  AssignmentsDoc,
  Placement,
  Section,
  TimetableDraft,
} from "@/lib/solver/types";
import { gridFor } from "@/lib/model/breaks";
import { isAway, maxInRow, planningData, teachesDepartment, teachesPaper } from "@/lib/model/staffing";
import { loadData, saveData } from "@/lib/client/api";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { ActionBar, FoldedList, Notice, Page, SavedNote, btnPrimary, card } from "@/components/ui";
import { SortTh } from "@/components/SortTh";
import { SortValue, dayValue, sortRows, useSort } from "@/lib/client/sort";
import { useOrientation } from "@/lib/client/useOrientation";
import TimetableGrid, { OrientationToggle } from "@/components/TimetableGrid";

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

type Issue = {
  severity: "error" | "warning";
  keys: string[]; // the classes to colour
  about?: string[]; // the classes it concerns, when none is to be coloured
  text: string;
};

export default function AssignPage() {
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [data, setData] = useState<Datasets | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [missing, setMissing] = useState(false);

  const [dept, setDept] = useState("");
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<GeneralSettings>(defaultGeneralSettings);
  const [orientation, setOrientation] = useOrientation();
  const sorter = useSort(); // the teachers table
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
      const gen = (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
      setGeneral(gen);
      setData(planningData(d, gen));
      setDraft(dr);
      if (doc) {
        setAssignments(doc.teachers ?? {});
      }
    })();
  }, []);

  useUnsavedGuard(dirty);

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

  // the department's own teachers first, then those who also teach here
  const deptTeachers = useMemo(
    () =>
      (data?.teachers ?? [])
        .filter((t) => teachesDepartment(t, shownDept))
        .sort(
          (a, b) =>
            Number(normName(b.department) === normName(shownDept)) -
            Number(normName(a.department) === normName(shownDept))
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

    const subjects = new Map((data?.papers ?? []).map((p) => [normName(p.name), p.subject]));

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
        if (!teachesDepartment(t, section.department)) {
          issues.push({
            severity: "warning",
            keys: [key],
            text: `${t.initials} belongs to ${t.department}, but “${section.label}” is a ${section.department} class. If that is right, tick “Teaches other depts” for them under Data → Teachers.`,
          });
        } else if (!section.extra && !teachesPaper(t, section.paper, subjects.get(normName(section.paper)) ?? "")) {
          issues.push({
            severity: "warning",
            keys: [key],
            text: `“${section.paper}” is not among the papers ${t.initials} (${t.name}) can teach.`,
          });
        }
        const away = isAway(t);
        if (normName(t.offDay) === normName(pl.day)) {
          issues.push({
            severity: "error",
            keys: [key],
            text: `${t.initials} (${t.name}) has ${t.offDay} off, but is given “${section.label}” on ${pl.day}.`,
          });
        } else if (Array.from({ length: section.periodsPerSession }, (_, k) => pl.period + k).some((p) => away(pl.day, p))) {
          issues.push({
            severity: "error",
            keys: [key],
            text: `${t.initials} (${t.name}) is not available on ${pl.day} P${pl.period}, but is given “${section.label}” then.`,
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
          about: [...days.values()].flatMap((periods) => [...periods.values()]),
          text: `${t.initials} (${t.name}) now has ${total} classes this week — above their maximum of ${t.maxPerWeek}.`,
        });
      }
      const limit = maxInRow(t, general);
      days.forEach((periods, day) => {
        const today = new Set(periods.values()).size; // a double period is one class
        if (t.maxPerDay && today > t.maxPerDay)
          issues.push({
            severity: "error",
            keys: [...new Set(periods.values())],
            text: `${t.initials} (${t.name}) has ${today} classes on ${day}, above their limit of ${t.maxPerDay} a day.`,
          });
        const sorted = [...periods.keys()].sort((a, b) => a - b);
        let run = 1;
        let longest = 1;
        for (let i = 1; i < sorted.length; i++) {
          run = sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
          longest = Math.max(longest, run);
        }
        if (longest > limit) {
          issues.push({
            severity: "warning",
            keys: [...new Set(periods.values())],
            text: `${t.initials} (${t.name}) teaches ${longest} classes in a row on ${day} (the limit is ${limit}).`,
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
  }, [assignments, data, draft, general, sectionById, teacherByInitials]);

  // progress for every department, shown in the picker
  const progress = useMemo(() => {
    const m = new Map<string, { done: number; all: number }>();
    (draft?.placements ?? []).forEach((p) => {
      const d = sectionById.get(p.sectionId)?.department;
      if (!d) return;
      const c = m.get(d) ?? { done: 0, all: 0 };
      c.all++;
      if (assignments[keyOf(p)]?.trim()) c.done++;
      m.set(d, c);
    });
    return m;
  }, [draft, sectionById, assignments]);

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
        teachers,
      } satisfies AssignmentsDoc);
      setMessage(r.ok ? "" : `Not saved: ${r.error}`);
      if (r.ok) setDirty(false);
    } finally {
      setSaving(false);
    }
  }

  /* ---------- render ---------- */

  if (missing)
    return (
      <Page title="Assign teachers">
        <Notice tone="warning">
          There is no timetable yet.{" "}
          <Link href="/generate" className="font-medium underline">
            Generate one
          </Link>{" "}
          first.
        </Notice>
      </Page>
    );
  if (!draft || !grid || !data) return <Page title="Assign teachers" />;

  const sortValue = (t: TeacherRow, by: string): SortValue => {
    const n = weeklyCount.get(normName(t.initials)) ?? 0;
    switch (by) {
      case "initials": return t.initials;
      case "name": return t.name;
      case "offDay": return dayValue(t.offDay);
      case "assigned": return n;
      case "casMin": return t.casMinPerWeek;
      case "max": return t.maxPerWeek;
      // over the maximum first, then those furthest from their CAS minimum
      default:
        return t.maxPerWeek > 0 && n > t.maxPerWeek
          ? -1000 - (n - t.maxPerWeek)
          : Math.min(0, n - t.casMinPerWeek);
    }
  };

  // only the chosen department's problems in full, and where the others are; one
  // that touches two departments is shown in both
  const deptsOf = (i: Issue) =>
    new Set((i.about ?? i.keys).map((k) => sectionById.get(sectionIdOf(k))?.department ?? ""));
  const here = issues.filter((i) => deptsOf(i).has(shownDept));
  const errors = here.filter((i) => i.severity === "error");
  const warnings = here.filter((i) => i.severity === "warning");
  const elsewhere = issues.filter((i) => !deptsOf(i).has(shownDept));
  const others = departments
    .map((d) => ({ d, n: elsewhere.filter((i) => deptsOf(i).has(d)).length }))
    .filter((x) => x.n > 0);

  return (
    <Page
      title="Assign teachers"
      intro="Pick a department and type initials into each class. For a shared class, separate them with a comma. The department's problems show as you type."
    >
      {general.deptsAllot && (
        <Notice tone="info">
          Departments allot their own teachers, so this page is optional. Give each department its timetable from{" "}
          <Link href="/export" className="font-medium underline">Export</Link>, or type the initials here once they
          have decided.
        </Notice>
      )}
      <ActionBar>
        <select
          aria-label="Department"
          value={shownDept}
          onChange={(e) => setDept(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
        >
          {departments.map((d) => (
            <option key={d} value={d}>
              {d} ({progress.get(d)?.done ?? 0} of {progress.get(d)?.all ?? 0} done)
            </option>
          ))}
        </select>
        {dirty ? (
          <button onClick={() => void save()} disabled={saving} className={btnPrimary}>
            {saving ? "Saving…" : "Save assignments"}
          </button>
        ) : (
          <SavedNote />
        )}
        <span className="ml-auto flex flex-wrap items-center gap-3">
          <OrientationToggle value={orientation} onChange={setOrientation} />
        </span>
        {message && <span className="w-full text-sm text-slate-700">{message}</span>}
      </ActionBar>

      {errors.length > 0 && (
        <Notice tone="error">
          <FoldedList items={errors.map((i) => i.text)} />
          <p className="mt-2">
            <Link href="/editor" className="font-medium underline">
              The Edit page
            </Link>{" "}
            suggests a fix for each clash: another time, or a colleague who is free. Save your changes here first.
          </p>
        </Notice>
      )}
      {warnings.length > 0 && (
        <Notice tone="warning">
          <FoldedList items={warnings.map((i) => i.text)} show={3} />
        </Notice>
      )}
      {elsewhere.length > 0 && (
        <details className="mt-3 px-1 text-sm text-slate-600">
          <summary className="cursor-pointer">
            {elsewhere.length} {here.length > 0 ? "more " : ""}problem{elsewhere.length > 1 ? "s" : ""} in other
            departments
          </summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {others.map(({ d, n }) => (
              <button
                key={d}
                onClick={() => setDept(d)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-100"
              >
                {d} <span className="font-normal text-slate-500">{n}</span>
              </button>
            ))}
          </div>
        </details>
      )}

      <section className={`${card} mt-4`}>
        <datalist id="dept-teacher-initials">
          {deptTeachers.map((t) => (
            <option key={t.initials} value={t.initials}>
              {t.name}
            </option>
          ))}
        </datalist>

        <div>
          <TimetableGrid
            grid={gridFor(grid, null)}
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
                    aria-label={`Teacher for ${item.section.label}, ${item.pl.day} period ${item.pl.period}`}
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

      </section>

      {/* per-teacher CAS summary */}
      <section className={`${card} mt-4`}>
        <h2 className="text-lg font-semibold">{shownDept} teachers — weekly counts</h2>
        <p className="mt-1 text-sm text-slate-600">
          Each assigned class counts once (a double period is one class), in every department. CAS
          minimums must be met; maximums must not be crossed.
        </p>
        {deptTeachers.length === 0 ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            No teachers entered for {shownDept} — add them under Data → Edit tables.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <SortTh by="initials" {...sorter} className="px-2 py-1.5">Initials</SortTh>
                  <SortTh by="name" {...sorter} className="px-2 py-1.5">Name</SortTh>
                  <SortTh by="offDay" {...sorter} className="px-2 py-1.5">P-Day</SortTh>
                  <SortTh by="assigned" {...sorter} className="px-2 py-1.5 text-right">Assigned</SortTh>
                  <SortTh by="casMin" {...sorter} className="px-2 py-1.5 text-right">CAS min</SortTh>
                  <SortTh by="max" {...sorter} className="px-2 py-1.5 text-right">Max</SortTh>
                  <SortTh by="status" {...sorter} className="px-2 py-1.5">Status</SortTh>
                </tr>
              </thead>
              <tbody>
                {sortRows(deptTeachers, sorter.sort, sortValue).map((t) => {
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
                      <td className="px-2 py-1.5">
                        {t.name}
                        {normName(t.department) !== normName(shownDept) && (
                          <span className="text-slate-500"> ({t.department})</span>
                        )}
                      </td>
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
    </Page>
  );
}
