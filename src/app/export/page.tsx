/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Stage 7: exports. Pick which views of the saved timetable to export
// (master table, cohorts, departments, rooms) and download them as an
// editable spreadsheet, a PDF, or a Word document. Teacher initials saved
// on the Assign page are included wherever departments have filled them in.

import { useEffect, useMemo, useState } from "react";
import { TimeGrid, defaultTimeGrid } from "@/lib/model/types";
import type { AssignmentsDoc, TimetableDraft } from "@/lib/solver/types";
import { loadData } from "@/lib/client/api";
import { OrientationToggle, Orientation } from "@/components/TimetableGrid";
import {
  ExportView,
  ViewKind,
  buildViewTable,
  flattenTable,
  listViews,
  unplacedLabels,
} from "@/lib/export/views";

const GROUPS: { kind: ViewKind; label: string; hint: string }[] = [
  { kind: "cohort", label: "Cohorts", hint: "one timetable per semester + major" },
  { kind: "department", label: "Departments", hint: "each department's classes" },
  { kind: "room", label: "Rooms", hint: "each room's weekly occupancy" },
];

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ExportPage() {
  const [draft, setDraft] = useState<TimetableDraft | null>(null);
  const [assignments, setAssignments] = useState<AssignmentsDoc | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [missingDraft, setMissingDraft] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [orientation, setOrientation] = useState<Orientation>("days-across");
  const [includeInitials, setIncludeInitials] = useState(true);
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
      setGrid((await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid());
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
      const tables = chosen.map((v) =>
        flattenTable(
          buildViewTable(v, draft, assignments, grid, includeInitials),
          orientation
        )
      );
      const unplaced = chosen.some((v) => v.kind === "master")
        ? unplacedLabels(draft)
        : [];
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "xlsx") {
        const { buildTimetableWorkbook } = await import("@/lib/export/xlsx");
        download(await buildTimetableWorkbook(tables, unplaced), `timetable-${stamp}.xlsx`);
      } else if (format === "pdf") {
        const { buildTimetablePdf } = await import("@/lib/export/pdf");
        download(buildTimetablePdf(tables, unplaced), `timetable-${stamp}.pdf`);
      } else {
        const { buildTimetableDocx } = await import("@/lib/export/docx");
        download(await buildTimetableDocx(tables, unplaced), `timetable-${stamp}.docx`);
      }
      setMessage(
        `Downloaded ${chosen.length} view${chosen.length > 1 ? "s" : ""} as ${format.toUpperCase()} ✓`
      );
    } finally {
      setBusy("");
    }
  }

  if (missingDraft) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Export</h1>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          There is no saved timetable yet — go to the Generate page and press
          “Generate draft timetable” first.
        </p>
      </main>
    );
  }

  if (!draft || !grid) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Export</h1>
        <p className="mt-4 text-slate-500">Loading the timetable…</p>
      </main>
    );
  }

  const master = byKind.get("master")?.[0];
  const editedAt = draft.editedAt ?? draft.generatedAt;

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Export</h1>
      <p className="mt-1 text-slate-600">
        Download the saved timetable as an editable spreadsheet, a PDF, or a Word
        document. Tick the views you want — each becomes its own sheet or page.
      </p>
      <p className="mt-2 text-sm text-slate-500">
        Exporting the timetable last saved on {new Date(editedAt).toLocaleString()}
        {initialsCount > 0
          ? ` · teacher initials filled in for ${initialsCount} class${initialsCount > 1 ? "es" : ""} (Assign page) are included.`
          : " · no teacher initials have been filled in on the Assign page yet."}
      </p>

      {/* view selection */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {master && (
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={selected.has(master.id)}
              onChange={() => toggle(master.id)}
              className="h-4 w-4 accent-indigo-600"
            />
            Master timetable — the entire college in one table
          </label>
        )}

        {GROUPS.map((g) => {
          const list = byKind.get(g.kind) ?? [];
          if (list.length === 0) return null;
          const on = list.filter((v) => selected.has(v.id)).length;
          return (
            <div key={g.kind} className="mt-5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm font-semibold text-slate-800">
                  {g.label} <span className="font-normal text-slate-500">— {g.hint}</span>
                </span>
                <span className="grow" />
                <button
                  onClick={() => toggleGroup(g.kind, on < list.length)}
                  className="text-sm font-medium text-indigo-600 hover:underline"
                >
                  {on < list.length ? `Select all ${list.length}` : "Clear all"}
                </button>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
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
            </div>
          );
        })}
      </section>

      {/* options + download */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <OrientationToggle value={orientation} onChange={setOrientation} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={includeInitials}
              onChange={(e) => setIncludeInitials(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            Include teacher initials where assigned
          </label>
          <span className="grow" />
          <span className="text-sm text-slate-500">
            {selected.size} view{selected.size === 1 ? "" : "s"} selected
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            onClick={() => void exportAs("xlsx")}
            disabled={busy !== ""}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {busy === "xlsx" ? "Building…" : "⬇ Excel spreadsheet (.xlsx)"}
          </button>
          <button
            onClick={() => void exportAs("pdf")}
            disabled={busy !== ""}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {busy === "pdf" ? "Building…" : "⬇ PDF"}
          </button>
          <button
            onClick={() => void exportAs("docx")}
            disabled={busy !== ""}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {busy === "docx" ? "Building…" : "⬇ Word document (.docx)"}
          </button>
        </div>
        {message && <p className="mt-3 text-sm text-slate-600">{message}</p>}
        <p className="mt-3 text-xs text-slate-400">
          The spreadsheet is fully editable — cell texts are plain text, one sheet
          per view. The PDF and Word files put each view on its own page.
        </p>
      </section>
    </main>
  );
}
