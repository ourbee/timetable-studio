/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Stage 7: exports. One list of what can be exported (whole college, semesters,
// students, departments, rooms), how it should look, then a download as an
// editable spreadsheet, a PDF, or a Word document. Teacher initials saved
// on the Assign page are included wherever they are filled in, unless
// departments allot their own teachers: then only if the user asks for them.

import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { TimeGrid } from "@/lib/model/types";
import type { AssignmentsDoc, TimetableDraft } from "@/lib/solver/types";
import { downloadBlob as download, loadData } from "@/lib/client/api";
import { loadWorkspace } from "@/lib/client/workspace";
import { BottomBar, Notice, Page, btnPrimary, btnSecondary, card } from "@/components/ui";
import { useOrientation } from "@/lib/client/useOrientation";
import { OrientationToggle } from "@/components/TimetableGrid";
import {
  ExportView,
  ViewKind,
  buildViewTable,
  printHeading,
  flattenTable,
  listViews,
  unplacedLabels,
} from "@/lib/export/views";

// In the order they are shown and exported. Names match the views on Edit.
const GROUPS: { kind: ViewKind; label: string; hint: string }[] = [
  { kind: "master", label: "Whole college", hint: "every class in one table" },
  { kind: "semester", label: "Semesters", hint: "all the classes of one semester" },
  { kind: "cohort", label: "Students", hint: "one timetable for each semester and major" },
  { kind: "department", label: "Departments", hint: "the classes each department teaches" },
  { kind: "room", label: "Rooms", hint: "what is on in each room" },
];

/** What to call one timetable in the list, and the semester it is listed under. */
function listed(v: ExportView): { name: string; under: string } {
  const cohort = v.kind === "cohort" ? /^Sem (\d+) · (.*)$/.exec(v.title) : null;
  return cohort
    ? { name: cohort[2], under: `Semester ${cohort[1]}` }
    : { name: v.title.replace(/ \((department|room)\)$/, ""), under: "" };
}

/** A tick box for several timetables at once: half-ticked when only some are chosen. */
function GroupTick({
  ids,
  selected,
  onSet,
  children,
}: {
  ids: string[];
  selected: Set<string>;
  onSet: (ids: string[], on: boolean) => void;
  children: ReactNode;
}) {
  const on = ids.filter((id) => selected.has(id)).length;
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={on === ids.length}
        ref={(el) => {
          if (el) el.indeterminate = on > 0 && on < ids.length;
        }}
        onChange={() => onSet(ids, on < ids.length)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
      />
      <span>{children}</span>
    </label>
  );
}

export default function ExportPage() {
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [assignments, setAssignments] = useState<AssignmentsDoc | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [heading, setHeading] = useState<string | undefined>();
  const [missingDraft, setMissingDraft] = useState(false);
  const [stale, setStale] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set(["master"]));
  const [open, setOpen] = useState<Set<ViewKind>>(new Set()); // groups showing their single timetables
  const [orientation, setOrientation] = useOrientation();
  const [includeInitials, setIncludeInitials] = useState(true);
  const [deptsAllot, setDeptsAllot] = useState(false);
  const [busy, setBusy] = useState<"" | "xlsx" | "pdf" | "docx">("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // initial load from the server on mount
     
    void (async () => {
      const d = await loadData<TimetableDraft>("timetable:draft");
      if (!d) {
        setMissingDraft(true);
        return;
      }
      setDraft(d);
      setAssignments(await loadData<AssignmentsDoc>("timetable:assignments"));
      const work = await loadWorkspace();
      setGrid(work.grid);
      setHeading(printHeading(work.general));
      setDeptsAllot(!!work.general.deptsAllot);
      setIncludeInitials(!work.general.deptsAllot);
      setStale(d.dataStamp !== undefined && d.dataStamp !== work.stamp);
    })();
  }, []);

  const views: ExportView[] = useMemo(
    () => (draft ? listViews(draft) : []),
    [draft]
  );
  const byKind = useMemo(() => {
    const m = new Map<ViewKind, ExportView[]>();
    views.forEach((v) => m.set(v.kind, [...(m.get(v.kind) ?? []), v]));
    return m;
  }, [views]);

  const initialsCount = useMemo(
    () =>
      Object.values(assignments?.teachers ?? {}).filter((t) => t.trim() !== "")
        .length,
    [assignments]
  );

  function setTicks(ids: string[], on: boolean) {
    setSelected((old) => {
      const next = new Set(old);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
    setMessage("");
  }

  function toggleOpen(kind: ViewKind) {
    setOpen((old) => {
      const next = new Set(old);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  }

  async function exportAs(format: "xlsx" | "pdf" | "docx") {
    if (!draft || !grid) return;
    const chosen = views.filter((v) => selected.has(v.id));
    setBusy(format);
    setMessage("Preparing the file…");
    try {
      const tables = chosen.map((v) => ({
        ...flattenTable(buildViewTable(v, draft, assignments, grid, includeInitials), orientation),
        heading,
      }));
      const unplaced = chosen.some((v) => v.kind === "master")
        ? unplacedLabels(draft)
        : [];
      const kinds = new Set(chosen.map((v) => v.kind));
      const wise =
        kinds.size > 1 ? "" : kinds.has("semester") ? "semester-wise-" : kinds.has("department") ? "department-wise-" : "";
      const file = `timetable-${wise}${new Date().toISOString().slice(0, 10)}`;
      if (format === "xlsx") {
        const { buildTimetableWorkbook } = await import("@/lib/export/xlsx");
        download(await buildTimetableWorkbook(tables, unplaced), `${file}.xlsx`);
      } else if (format === "pdf") {
        const { buildTimetablePdf } = await import("@/lib/export/pdf");
        download(buildTimetablePdf(tables, unplaced), `${file}.pdf`);
      } else {
        const { buildTimetableDocx } = await import("@/lib/export/docx");
        download(await buildTimetableDocx(tables, unplaced), `${file}.docx`);
      }
      setMessage(
        `Downloaded ${chosen.length} timetable${chosen.length > 1 ? "s" : ""} as ${format.toUpperCase()} ✓`
      );
    } catch {
      setMessage("The file could not be made. Try fewer timetables at once, or another format.");
    } finally {
      setBusy("");
    }
  }

  if (missingDraft)
    return (
      <Page title="Export">
        <Notice tone="warning">
          There is no timetable yet.{" "}
          <Link href="/generate" className="font-medium underline">
            Generate one
          </Link>{" "}
          first.
        </Notice>
      </Page>
    );
  if (!draft || !grid) return <Page title="Export" />;

  const allIds = views.map((v) => v.id);
  const nothing = busy !== "" || selected.size === 0;
  const link = "font-medium text-indigo-700 hover:underline disabled:text-slate-400 disabled:no-underline";

  const single = (v: ExportView) => (
    <label key={v.id} className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
      <input
        type="checkbox"
        checked={selected.has(v.id)}
        onChange={(e) => setTicks([v.id], e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
      />
      {listed(v).name}
    </label>
  );

  return (
    <Page
      title="Export"
      intro={`Each timetable you tick gets its own sheet or page. Last saved ${new Date(
        draft.editedAt ?? draft.generatedAt
      ).toLocaleString()}.`}
    >
      {draft.unplaced.length > 0 && (
        <Notice tone="warning">
          {draft.unplaced.length} weekly classes are not on this timetable yet. They are listed with the whole-college
          table.{" "}
          <Link href="/editor" className="font-medium underline">
            Place them by hand
          </Link>
        </Notice>
      )}
      {stale && (
        <Notice tone="warning">
          Your data or settings changed after this timetable was made.{" "}
          <Link href="/generate" className="font-medium underline">
            Generate again
          </Link>{" "}
          if the changes matter.
        </Notice>
      )}

      <section className={`${card} mt-5`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold">Which timetables</h2>
          <span className="flex gap-4 text-sm">
            <button onClick={() => setTicks(allIds, true)} disabled={selected.size === allIds.length} className={link}>
              Select all
            </button>
            <button onClick={() => setTicks(allIds, false)} disabled={selected.size === 0} className={link}>
              Clear
            </button>
          </span>
        </div>

        <ul className="mt-2 divide-y divide-slate-100">
          {GROUPS.map((g) => {
            const list = byKind.get(g.kind) ?? [];
            if (list.length === 0) return null;
            const ids = list.map((v) => v.id);
            const on = ids.filter((id) => selected.has(id)).length;
            const isOpen = open.has(g.kind);
            const unders = [...new Set(list.map((v) => listed(v).under))];
            return (
              <li key={g.kind} className="py-3">
                <div className="flex items-start justify-between gap-4">
                  <GroupTick ids={ids} selected={selected} onSet={setTicks}>
                    <span className="font-semibold text-slate-800">{g.label}</span>
                    <span className="text-slate-500"> · {g.hint}</span>
                  </GroupTick>
                  {g.kind !== "master" && (
                    <button
                      onClick={() => toggleOpen(g.kind)}
                      aria-expanded={isOpen}
                      aria-controls={`pick-${g.kind}`}
                      aria-label={`${isOpen ? "Hide" : "Choose"} single timetables: ${g.label}, ${on} of ${list.length} ticked`}
                      className="shrink-0 whitespace-nowrap text-sm font-medium text-indigo-700 hover:underline"
                    >
                      {on > 0 && on < list.length ? `${on} of ${list.length}` : list.length} {isOpen ? "▴" : "▾"}
                    </button>
                  )}
                </div>
                {isOpen && (
                  <div id={`pick-${g.kind}`} className="mt-3 space-y-4 pl-7">
                    {unders.map((under) => {
                      const group = list.filter((v) => listed(v).under === under);
                      return (
                        <div key={under}>
                          {under && (
                            <GroupTick ids={group.map((v) => v.id)} selected={selected} onSet={setTicks}>
                              <span className="font-medium text-slate-800">{under}</span>
                            </GroupTick>
                          )}
                          <div
                            className={`grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3 ${
                              under ? "mt-1.5 pl-7" : ""
                            }`}
                          >
                            {group.map(single)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className={`${card} mt-4 flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <h2 className="text-lg font-semibold">How they look</h2>
        <OrientationToggle value={orientation} onChange={setOrientation} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={includeInitials}
            onChange={(e) => setIncludeInitials(e.target.checked)}
            className="h-4 w-4 accent-indigo-600"
          />
          Teacher initials
          {initialsCount === 0
            ? " (none filled in yet)"
            : deptsAllot && !includeInitials && " (left out: departments allot their own)"}
        </label>
      </section>

      <BottomBar>
        <span className="w-full text-sm font-medium text-slate-700 sm:mr-2 sm:w-auto">
          {selected.size === 0
            ? "Tick a timetable to download"
            : `Download ${selected.size} timetable${selected.size === 1 ? "" : "s"}`}
        </span>
        <button
          onClick={() => void exportAs("xlsx")}
          disabled={nothing}
          className={btnPrimary}
          title="Fully editable, one sheet per timetable"
        >
          {busy === "xlsx" ? "Building…" : "Excel"}
        </button>
        <button onClick={() => void exportAs("pdf")} disabled={nothing} className={btnSecondary}>
          {busy === "pdf" ? "Building…" : "PDF"}
        </button>
        <button onClick={() => void exportAs("docx")} disabled={nothing} className={btnSecondary}>
          {busy === "docx" ? "Building…" : "Word"}
        </button>
        <span role="status" className="text-sm text-slate-700">
          {message}
        </span>
      </BottomBar>
    </Page>
  );
}
