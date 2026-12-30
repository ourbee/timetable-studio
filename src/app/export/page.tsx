/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Stage 7: exports. Pick which views of the saved timetable to export
// (master table, semesters, cohorts, departments, rooms) and download them as
// an editable spreadsheet, a PDF, or a Word document. Teacher initials saved
// on the Assign page are included wherever they are filled in, unless
// departments allot their own teachers: then only if the user asks for them.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { TimeGrid } from "@/lib/model/types";
import type { AssignmentsDoc, TimetableDraft } from "@/lib/solver/types";
import { downloadBlob as download, loadData } from "@/lib/client/api";
import { loadWorkspace } from "@/lib/client/workspace";
import { ActionBar, Notice, Page, btnPrimary, btnSecondary, card } from "@/components/ui";
import { OrientationToggle, Orientation } from "@/components/TimetableGrid";
import {
  ExportView,
  ViewKind,
  buildViewTable,
  printHeading,
  flattenTable,
  listViews,
  unplacedLabels,
} from "@/lib/export/views";

const GROUPS: { kind: ViewKind; label: string; hint: string }[] = [
  { kind: "semester", label: "Semesters", hint: "all the classes of one semester" },
  { kind: "cohort", label: "Cohorts", hint: "one timetable per semester + major" },
  { kind: "department", label: "Departments", hint: "each department's classes" },
  { kind: "room", label: "Rooms", hint: "each room's weekly occupancy" },
];

export default function ExportPage() {
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [assignments, setAssignments] = useState<AssignmentsDoc | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [heading, setHeading] = useState<string | undefined>();
  const [missingDraft, setMissingDraft] = useState(false);
  const [stale, setStale] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [orientation, setOrientation] = useState<Orientation>("days-down");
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
      setSelected(new Set(listViews(d).map((v) => v.id))); // everything, by default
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

  function toggle(id: string) {
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setMessage("");
  }

  function toggleGroup(kind: ViewKind, on: boolean) {
    setSelected((old) => {
      const next = new Set(old);
      (byKind.get(kind) ?? []).forEach((v) => (on ? next.add(v.id) : next.delete(v.id)));
      return next;
    });
    setMessage("");
  }

  async function exportAs(format: "xlsx" | "pdf" | "docx") {
    if (!draft || !grid) return;
    const chosen = views.filter((v) => selected.has(v.id));
    if (chosen.length === 0) {
      setMessage("Tick at least one view to export.");
      return;
    }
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
        `Downloaded ${chosen.length} view${chosen.length > 1 ? "s" : ""} as ${format.toUpperCase()} ✓`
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

  const master = byKind.get("master")?.[0];
  const idsOf = (kind: ViewKind) => (byKind.get(kind) ?? []).map((v) => v.id);
  const quick: { label: string; ids: string[] }[] = [
    { label: "Everything", ids: views.map((v) => v.id) },
    { label: "Whole college only", ids: master ? [master.id] : [] },
    { label: "Semester-wise", ids: idsOf("semester") },
    { label: "Department-wise", ids: idsOf("department") },
    { label: "Nothing", ids: [] },
  ];
  const isQuick = (ids: string[]) => ids.length === selected.size && ids.every((id) => selected.has(id));

  return (
    <Page title="Export" intro="Choose the timetables you want, then a format. Each one gets its own sheet or page.">
      <ActionBar>
        <button
          onClick={() => void exportAs("xlsx")}
          disabled={busy !== "" || selected.size === 0}
          className={btnPrimary}
          title="Fully editable, one sheet per timetable"
        >
          {busy === "xlsx" ? "Building…" : "⬇ Excel"}
        </button>
        <button onClick={() => void exportAs("pdf")} disabled={busy !== "" || selected.size === 0} className={btnSecondary}>
          {busy === "pdf" ? "Building…" : "⬇ PDF"}
        </button>
        <button onClick={() => void exportAs("docx")} disabled={busy !== "" || selected.size === 0} className={btnSecondary}>
          {busy === "docx" ? "Building…" : "⬇ Word"}
        </button>
        <span className="text-sm text-slate-600">
          {selected.size} timetable{selected.size === 1 ? "" : "s"} selected
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-3">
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
          <OrientationToggle value={orientation} onChange={setOrientation} />
        </span>
        {message && (
          <span role="status" className="w-full text-sm text-slate-700">
            {message}
          </span>
        )}
      </ActionBar>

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

      <section className={`${card} mt-4`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">Include:</span>
          {quick.map((q) => (
            <button
              key={q.label}
              onClick={() => {
                setSelected(new Set(q.ids));
                setMessage("");
              }}
              aria-pressed={isQuick(q.ids)}
              className={`rounded-lg border px-3 py-1.5 font-medium ${
                isQuick(q.ids)
                  ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                  : "border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {q.label}
            </button>
          ))}
          <span className="ml-auto text-slate-500">
            Last saved {new Date(draft.editedAt ?? draft.generatedAt).toLocaleString()}
          </span>
        </div>
        {master && (
          <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={selected.has(master.id)}
              onChange={() => toggle(master.id)}
              className="h-4 w-4 accent-indigo-600"
            />
            Whole college in one table
          </label>
        )}

        {GROUPS.map((g) => {
          const list = byKind.get(g.kind) ?? [];
          if (list.length === 0) return null;
          const on = list.filter((v) => selected.has(v.id)).length;
          return (
            <details key={g.kind} className="mt-3 border-t border-slate-100 pt-3">
              <summary className="cursor-pointer text-sm">
                <input
                  type="checkbox"
                  aria-label={`All ${g.label.toLowerCase()}`}
                  checked={on === list.length}
                  ref={(el) => {
                    if (el) el.indeterminate = on > 0 && on < list.length;
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggleGroup(g.kind, on < list.length)}
                  className="mx-2 h-4 w-4 align-middle accent-indigo-600"
                />
                <span className="font-semibold text-slate-800">{g.label}</span>
                <span className="text-slate-500">
                  {" "}
                  · {on} of {list.length} · {g.hint}
                </span>
              </summary>
              <div className="mt-2 grid grid-cols-1 gap-1 pl-6 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((v) => (
                  <label key={v.id} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={selected.has(v.id)}
                      onChange={() => toggle(v.id)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    {v.title.replace(" (department)", "").replace(" (room)", "")}
                  </label>
                ))}
              </div>
            </details>
          );
        })}
      </section>
    </Page>
  );
}
