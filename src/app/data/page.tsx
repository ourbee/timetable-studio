/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// View & Edit Data: five editable tables (Combinations, Papers, Teachers,
// Enrolment, Rooms) over the same stored documents the Import page writes.
// Every save re-runs the full plain-language validation; errors block saving.

import { useEffect, useMemo, useState } from "react";
import {
  DATASET_KEYS,
  DatasetKey,
  Datasets,
  TimeGrid,
  ValidationIssue,
} from "@/lib/model/types";
import { loadData, saveData } from "@/lib/client/api";

/* ---------- Column configuration drives the whole editor ---------- */

type ColKind = "text" | "int" | "bool" | "csv";
type Col = { key: string; label: string; kind: ColKind; width?: string };

const COLUMNS: Record<DatasetKey, Col[]> = {
  combinations: [
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "major", label: "Major (or ALL)", kind: "text" },
    { key: "component", label: "Component", kind: "text", width: "w-28" },
    { key: "compulsory", label: "Compulsory", kind: "bool", width: "w-20" },
    { key: "options", label: "Options (comma-separated if a choice)", kind: "csv" },
  ],
  papers: [
    { key: "subject", label: "Subject or Paper Name", kind: "text" },
    { key: "component", label: "Course Type", kind: "text", width: "w-24" },
    { key: "department", label: "Department offered by", kind: "text" },
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "sessionsPerWeek", label: "Sessions/wk", kind: "int", width: "w-20" },
    { key: "periodsPerSession", label: "Periods/session", kind: "int", width: "w-20" },
    { key: "roomType", label: "Room type", kind: "text", width: "w-24" },
    { key: "title", label: "Paper title (optional)", kind: "text" },
  ],
  teachers: [
    { key: "initials", label: "Initials", kind: "text", width: "w-20" },
    { key: "name", label: "Name", kind: "text" },
    { key: "department", label: "Department", kind: "text" },
    { key: "rank", label: "Rank", kind: "text" },
    { key: "casMinPerWeek", label: "Min (CAS)", kind: "int", width: "w-20" },
    { key: "maxPerWeek", label: "Max", kind: "int", width: "w-16" },
    { key: "offDay", label: "Off-day", kind: "text", width: "w-28" },
  ],
  enrolment: [
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "major", label: "Major", kind: "text" },
    { key: "component", label: "Component (blank = total)", kind: "text" },
    { key: "option", label: "Option (blank = total)", kind: "text" },
    { key: "students", label: "Students", kind: "int", width: "w-24" },
  ],
  rooms: [
    { key: "room", label: "Room", kind: "text" },
    { key: "capacity", label: "Capacity", kind: "int", width: "w-24" },
    { key: "type", label: "Type", kind: "text", width: "w-28" },
  ],
};

const LABELS: Record<DatasetKey, string> = {
  combinations: "Combinations",
  papers: "Papers",
  teachers: "Teachers",
  enrolment: "Enrolment",
  rooms: "Rooms",
};

type Row = Record<string, unknown>;
type Tables = Record<DatasetKey, Row[]>;

function emptyRow(cols: Col[]): Row {
  const r: Row = {};
  cols.forEach((c) => {
    r[c.key] = c.kind === "int" ? 0 : c.kind === "bool" ? true : c.kind === "csv" ? [] : "";
  });
  return r;
}

export default function DataPage() {
  const [tables, setTables] = useState<Tables | null>(null);
  const [active, setActive] = useState<DatasetKey>("combinations");
  const [dirty, setDirty] = useState(false);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function reload() {
    const t = {} as Tables;
    for (const key of DATASET_KEYS) {
      t[key] = ((await loadData<Row[]>(`dataset:${key}`)) ?? []) as Row[];
    }
    setTables(t);
    setDirty(false);
    setIssues([]);
    setMessage("");
  }

  useEffect(() => {
    // Initial load from the server; state updates only after responses arrive.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, []);

  const errors = useMemo(() => issues.filter((i) => i.severity === "error"), [issues]);
  const warnings = useMemo(() => issues.filter((i) => i.severity === "warning"), [issues]);

  if (!tables) {
    return <main className="mx-auto max-w-5xl px-6 py-12 text-slate-500">Loading…</main>;
  }

  function setCell(row: number, col: Col, raw: string | boolean) {
    setTables((t) => {
      if (!t) return t;
      const rows = t[active].map((r, i) => {
        if (i !== row) return r;
        let value: unknown = raw;
        if (col.kind === "int") value = Math.trunc(Number(raw) || 0);
        if (col.kind === "csv")
          value = String(raw).split(",").map((s) => s.trim()).filter(Boolean);
        return { ...r, [col.key]: value };
      });
      return { ...t, [active]: rows };
    });
    setDirty(true);
    setMessage("");
  }

  function addRow() {
    setTables((t) => t && { ...t, [active]: [...t[active], emptyRow(COLUMNS[active])] });
    setDirty(true);
  }

  function deleteRow(i: number) {
    setTables((t) => t && { ...t, [active]: t[active].filter((_, j) => j !== i) });
    setDirty(true);
  }

  async function saveAll() {
    if (!tables) return;
    setBusy(true);
    setMessage("Checking…");
    try {
      const { validateDatasets } = await import("@/lib/model/validate");
      const { paperDisplayName } = await import("@/lib/model/types");
      const grid = await loadData<TimeGrid>("time_grid");
      // The display name is derived, never edited directly: the custom title
      // if given, otherwise "Subject — Course Type (Sem N)".
      const withNames = {
        ...tables,
        papers: tables.papers.map((p) => {
          const subject = String(p.subject ?? "").trim() || String(p.department ?? "").trim();
          const title = String(p.title ?? "").trim();
          return {
            ...p,
            subject,
            name:
              title ||
              paperDisplayName(subject, String(p.component ?? ""), Number(p.semester)),
          };
        }),
      };
      setTables(withNames);
      const tablesToSave = withNames;
      const found = validateDatasets(tablesToSave as unknown as Datasets, grid);
      setIssues(found);
      if (found.some((i) => i.severity === "error")) {
        setMessage("Fix the red problems below, then save again.");
        return;
      }
      for (const key of DATASET_KEYS) {
        const r = await saveData(`dataset:${key}`, tablesToSave[key]);
        if (!r.ok) {
          setMessage(`Could not save ${LABELS[key]}: ${r.error}`);
          return;
        }
      }
      setDirty(false);
      setMessage("All changes saved ✓");
    } finally {
      setBusy(false);
    }
  }

  function cellValue(row: Row, col: Col): string {
    const v = row[col.key];
    if (col.kind === "csv") return Array.isArray(v) ? v.join(", ") : "";
    return v === undefined || v === null ? "" : String(v);
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">View &amp; Edit Data</h1>
      <p className="mt-1 text-slate-600">
        The same data the Import page uploads — editable by hand. Saving re-checks
        everything and explains any problem before it reaches the database.
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {DATASET_KEYS.map((key) => (
          <button
            key={key}
            onClick={() => setActive(key)}
            className={`rounded-lg border px-4 py-2 text-sm font-medium ${
              active === key
                ? "border-indigo-500 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {LABELS[key]} ({tables[key].length})
          </button>
        ))}
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left">
              {COLUMNS[active].map((c) => (
                <th key={c.key} className="px-3 py-2 font-semibold text-slate-700">
                  {c.label}
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {tables[active].length === 0 && (
              <tr>
                <td
                  colSpan={COLUMNS[active].length + 1}
                  className="px-3 py-6 text-center text-slate-400"
                >
                  No rows yet — add one below, or load data via Import &amp; Data.
                </td>
              </tr>
            )}
            {tables[active].map((row, i) => (
              <tr key={i} className="border-b border-slate-100 last:border-0">
                {COLUMNS[active].map((col) => (
                  <td key={col.key} className="px-1.5 py-1">
                    {col.kind === "bool" ? (
                      <input
                        type="checkbox"
                        checked={Boolean(row[col.key])}
                        onChange={(e) => setCell(i, col, e.target.checked)}
                        className="ml-3 h-4 w-4 accent-indigo-600"
                      />
                    ) : (
                      <input
                        type={col.kind === "int" ? "number" : "text"}
                        value={cellValue(row, col)}
                        onChange={(e) => setCell(i, col, e.target.value)}
                        className={`${col.width ?? "w-full min-w-32"} rounded-md border border-transparent px-2 py-1 hover:border-slate-200 focus:border-indigo-400 focus:outline-none`}
                      />
                    )}
                  </td>
                ))}
                <td className="px-1 text-center">
                  <button
                    onClick={() => deleteRow(i)}
                    title="Delete this row"
                    className="rounded px-2 py-1 text-slate-300 hover:bg-red-50 hover:text-red-600"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          onClick={addRow}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          + Add row
        </button>
        <button
          onClick={saveAll}
          disabled={!dirty || busy}
          className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save all changes"}
        </button>
        <button
          onClick={reload}
          disabled={!dirty || busy}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
        >
          Discard changes &amp; reload
        </button>
        {dirty && <span className="text-sm font-medium text-amber-600">Unsaved changes</span>}
        {message && <span className="text-sm text-slate-600">{message}</span>}
      </div>

      {errors.length > 0 && (
        <div className="mt-4 rounded-lg bg-red-50 p-4">
          <p className="text-sm font-semibold text-red-800">
            {errors.length} problem{errors.length > 1 ? "s" : ""} must be fixed:
          </p>
          <ul className="mt-2 space-y-1 text-sm text-red-800">
            {errors.slice(0, 20).map((e, i) => (
              <li key={i}>
                ✕ {e.sheet}
                {e.row ? ` (row ${e.row})` : ""}: {e.message}
              </li>
            ))}
            {errors.length > 20 && <li>…and {errors.length - 20} more.</li>}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="mt-4 rounded-lg bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-800">
            {warnings.length} thing{warnings.length > 1 ? "s" : ""} worth knowing:
          </p>
          <ul className="mt-2 space-y-1 text-sm text-amber-800">
            {warnings.slice(0, 20).map((w, i) => (
              <li key={i}>
                ⚠ {w.sheet}
                {w.row ? ` (row ${w.row})` : ""}: {w.message}
              </li>
            ))}
            {warnings.length > 20 && <li>…and {warnings.length - 20} more.</li>}
          </ul>
        </div>
      )}
    </main>
  );
}
