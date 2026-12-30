/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Generate: build the section plan from stored data, run the solver, and save
// the result as "timetable:draft" (the Edit step picks it up from there).
// Classes locked in the editor keep their place when generating again.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { PlanResult } from "@/lib/solver/plan";
import type { AssignmentsDoc, Placement, TimetableDraft, TimetableVersion } from "@/lib/solver/types";
import { loadData, saveData } from "@/lib/client/api";
import { Workspace, loadWorkspace } from "@/lib/client/workspace";
import { BoardView, chipFor, entitiesOf, gridForView } from "@/lib/client/boardView";
import { useOrientation } from "@/lib/client/useOrientation";
import TimetableGrid from "@/components/TimetableGrid";
import ViewPicker from "@/components/ViewPicker";
import { FoldedList, Notice, Page, btnPrimary, card } from "@/components/ui";

const RESTARTS = 6;
const MAX_VERSIONS = 12;
const keyOf = (p: Placement) => `${p.sectionId}#${p.session}`;

export default function GeneratePage() {
  const [work, setWork] = useState<Workspace | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [empty, setEmpty] = useState(false);
  const [teachers, setTeachers] = useState<Record<string, string>>({});
  const [keepTeachers, setKeepTeachers] = useState(true);
  const [view, setView] = useState<BoardView>("cohort");
  const [entity, setEntity] = useState("");
  const [orientation, setOrientation] = useOrientation();

  useEffect(() => {
    void (async () => {
      const w = await loadWorkspace();
      if (w.data.combinations.length === 0 || w.data.papers.length === 0) {
        setEmpty(true);
        return;
      }
      const { buildPlan } = await import("@/lib/solver/plan");
      setWork(w);
      setPlan(buildPlan(w.data, w.grid, w.general));
      setDraft(await loadData<TimetableDraft>("timetable:draft"));
      setTeachers((await loadData<AssignmentsDoc>("timetable:assignments"))?.teachers ?? {});
      setKeepTeachers(!w.general.deptsAllot); // they allot afresh once they have their slots
    })();
  }, []);

  // teachers count only for classes that are still in the plan
  const allotted = useMemo(
    () =>
      (plan?.sections ?? []).reduce(
        (n, s) =>
          n + Array.from({ length: s.sessionsPerWeek }, (_, i) => teachers[`${s.id}#${i}`]?.trim()).filter(Boolean).length,
        0
      ),
    [plan, teachers]
  );

  async function generate() {
    if (!plan || !work) return;
    const locks = new Set(draft?.locks ?? []);
    if (draft?.editedAt) {
      const kept = locks.size > 0 ? ` The ${locks.size} class(es) you locked will stay where they are.` : "";
      const ok = window.confirm(
        `You have edited this timetable by hand. Generating again replaces those changes.${kept}\n\n` +
          "The current timetable will be kept under Saved versions on the Edit page. Continue?"
      );
      if (!ok) return;
      const versions = (await loadData<TimetableVersion[]>("timetable:versions")) ?? [];
      const saved =
        versions.length < MAX_VERSIONS &&
        (
          await saveData("timetable:versions", [
            ...versions,
            {
              id: `${Date.now()}-auto`,
              name: `Before generating again (${new Date().toLocaleDateString()})`,
              savedAt: new Date().toISOString(),
              sections: draft.sections,
              placements: draft.placements,
              locks: [...locks],
            } satisfies TimetableVersion,
          ])
        ).ok;
      if (
        !saved &&
        !window.confirm("The current timetable could NOT be kept: there is no room for another version. Replace it anyway?")
      )
        return;
    }

    setMessage("");
    setBusy("Solving…");
    try {
      const { solveInSteps } = await import("@/lib/solver/engine");
      const { buildEnvironment } = await import("@/lib/solver/plan");
      const input = keepTeachers
        ? buildEnvironment(plan.sections, work.data, work.grid, work.general, teachers)
        : plan.input;
      const fixed = (draft?.placements ?? []).filter((p) => locks.has(keyOf(p)));
      const result = await solveInSteps(
        input,
        { restarts: RESTARTS, seed: Date.now() % 100000, fixed },
        setBusy
      );
      // a lock survives only if its class really is still in the same place
      const where = (p: Placement) => `${keyOf(p)}|${p.day}|${p.period}|${p.room}`;
      const now = new Set(result.placements.map(where));
      const stillLocked = fixed.filter((p) => now.has(where(p))).map(keyOf);
      const newDraft: TimetableDraft = {
        generatedAt: new Date().toISOString(),
        sections: plan.sections,
        placements: result.placements,
        unplaced: result.unplaced,
        softScore: result.softScore,
        planWarnings: plan.warnings,
        locks: stillLocked,
        dataStamp: work.stamp,
      };
      setDraft(newDraft);
      const r = await saveData("timetable:draft", newDraft);
      const notes = [
        r.ok ? "Timetable generated and saved." : `Timetable generated, but NOT saved: ${r.error}`,
      ];
      if (fixed.length > stillLocked.length)
        notes.push(`${fixed.length - stillLocked.length} locked class(es) no longer fit and were moved.`);
      if (allotted > 0)
        notes.push(
          keepTeachers
            ? "Every class kept its teacher, and is at a time when they are free."
            : "Teacher initials were kept, but classes have moved — check the Teachers page."
        );
      setMessage(notes.join(" "));
    } finally {
      setBusy("");
    }
  }

  // Checked afresh, the way the Edit page does it: hand edits, a restored backup
  // or changed data can all bring in clashes after the timetable was made.
  // null while the check is still running.
  const [clashes, setClashes] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!draft || !work) return;
      setClashes(null);
      const { buildEnvironment } = await import("@/lib/solver/plan");
      const { findClashes } = await import("@/lib/solver/engine");
      const env = buildEnvironment(draft.sections, work.data, work.grid, work.general, teachers);
      if (!cancelled) setClashes(findClashes(env, draft.placements).length);
    })();
    return () => {
      cancelled = true;
    };
  }, [draft, work, teachers]);

  const entities = useMemo(
    () => (draft ? entitiesOf(view, draft.sections, draft.placements) : []),
    [draft, view]
  );
  const shown = entities.includes(entity) ? entity : (entities[0] ?? "");

  const cells = useMemo(() => {
    const out = new Map<string, { title: string; detail: string }[]>();
    if (!draft) return out;
    const byId = new Map(draft.sections.map((s) => [s.id, s]));
    draft.placements.forEach((p) => {
      const s = byId.get(p.sectionId);
      const chip = s && chipFor(view, shown, s, p);
      if (!chip) return;
      for (let k = 0; k < s.periodsPerSession; k++) {
        const key = `${p.day}|${p.period + k}`;
        out.set(key, [...(out.get(key) ?? []), chip]);
      }
    });
    return out;
  }, [draft, view, shown]);

  // one line per class rather than one per missing weekly session
  const missing = useMemo(() => {
    const bySection = new Map<string, { n: number; reasons: Record<string, number> }>();
    draft?.unplaced.forEach((u) => {
      const m = bySection.get(u.sectionId) ?? { n: 0, reasons: {} };
      m.n++;
      Object.entries(u.reasons).forEach(([k, v]) => (m.reasons[k] = (m.reasons[k] ?? 0) + v));
      bySection.set(u.sectionId, m);
    });
    return [...bySection].map(([id, m]) => {
      const label = draft?.sections.find((s) => s.id === id)?.label ?? id;
      const why = Object.entries(m.reasons).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
      return `${label}: ${m.n} a week${why.length ? ` — ${why.join("; ")}` : ""}`;
    });
  }, [draft]);

  if (empty)
    return (
      <Page title="Generate the timetable">
        <Notice tone="warning">
          There is no data yet. <Link href="/import" className="font-medium underline">Add your data</Link> first.
        </Notice>
      </Page>
    );
  if (!plan || !work)
    return (
      <Page title="Generate the timetable">
        <p className="mt-4 text-slate-500">Working out which classes are needed…</p>
      </Page>
    );

  const weekly = plan.sections.reduce((s, x) => s + x.sessionsPerWeek, 0);
  const extras = plan.sections.reduce((s, x) => s + (x.extra ? x.sessionsPerWeek : 0), 0);
  // extra classes that found no room are worth a mention, not an alarm
  const extraIds = new Set(draft?.sections.filter((s) => s.extra).map((s) => s.id));
  const onlyExtras = !!draft && draft.unplaced.length > 0 && draft.unplaced.every((u) => extraIds.has(u.sectionId));
  const stale = draft?.dataStamp !== undefined && draft.dataStamp !== work.stamp;

  return (
    <Page
      title="Generate the timetable"
      intro="Gives every class a day, period and room with no clashes. Teachers are filled in later, by department."
    >
      <section className={`${card} mt-5`}>
        <div className="flex flex-wrap items-center gap-4">
          <button onClick={() => void generate()} disabled={busy !== ""} className={btnPrimary}>
            {busy || (draft ? "Generate again" : "Generate timetable")}
          </button>
          <p className="text-sm text-slate-600">
            <b>{weekly}</b> weekly classes in <b>{plan.sections.length}</b> groups, semester
            {plan.semestersPlanned.length === 1 ? "" : "s"} {plan.semestersPlanned.join(", ") || "—"}
            {extras > 0 && `, including ${extras} extra`}
          </p>
        </div>
        {allotted > 0 && (
          <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={keepTeachers}
              onChange={(e) => setKeepTeachers(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Keep the teachers already allotted ({allotted} classes), and never need one in two places at once
            </span>
          </label>
        )}
        {message && <p className="mt-3 text-sm text-slate-700">{message}</p>}
        {stale && !busy && (
          <Notice tone="warning">
            Your data or settings changed after this timetable was made. Generate again to bring it up to date.
          </Notice>
        )}
        {plan.warnings.length > 0 && (
          <Notice tone="warning">
            <p className="font-semibold">Worth knowing about the data</p>
            <FoldedList items={plan.warnings} show={3} />
          </Notice>
        )}
      </section>

      {draft && (
        <>
          <Notice
            tone={
              clashes || (draft.unplaced.length > 0 && !onlyExtras) ? "error" : onlyExtras ? "warning" : clashes === null ? "info" : "ok"
            }
          >
            <p className="font-semibold">
              {onlyExtras
                ? `Every regular class is placed. ${draft.unplaced.length} extra class${draft.unplaced.length === 1 ? "" : "es"} found no room`
                : draft.unplaced.length > 0
                ? `${draft.placements.length} classes placed, ${draft.unplaced.length} could not be placed`
                : `${clashes === 0 ? "✓ " : ""}All ${draft.placements.length} weekly classes placed${clashes === 0 ? ", with no clashes" : ""}`}
            </p>
            {clashes === null && <p className="mt-1">Checking for clashes…</p>}
            {!!clashes && (
              <p className="mt-1">
                {clashes} clash{clashes === 1 ? "" : "es"} on this timetable. The{" "}
                <Link href="/editor" className="font-medium underline">Edit page</Link> lists{" "}
                {clashes === 1 ? "it" : "them"} and suggests fixes.
              </p>
            )}
            {missing.length > 0 && (
              <>
                <FoldedList items={missing} show={4} />
                <p className="mt-2">
                  The <Link href="/feasibility" className="font-medium underline">Check page</Link> shows what
                  is short: rooms, teachers or periods.
                </p>
              </>
            )}
          </Notice>

          <section className={`${card} mt-4`}>
            <ViewPicker
              view={view}
              onView={setView}
              entity={shown}
              entities={entities}
              onEntity={setEntity}
              orientation={orientation}
              onOrientation={setOrientation}
            />
            <div className="mt-4">
              <TimetableGrid
                grid={gridForView(work.grid, view, shown)}
                orientation={orientation}
                items={cells}
                renderItem={(t) => (
                  <span className="mb-1 block rounded bg-indigo-50 px-1.5 py-1 text-indigo-950">
                    <span className="block font-medium">{t.title}</span>
                    <span className="block text-indigo-900/70">{t.detail}</span>
                  </span>
                )}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {view === "cohort" && "Two classes in one box are alternatives: each student attends one. "}
              Generated {new Date(draft.generatedAt).toLocaleString()} · comfort score {draft.softScore} (lower
              means fewer gaps, steadier days and more classes in home rooms).
            </p>
          </section>
        </>
      )}
    </Page>
  );
}
