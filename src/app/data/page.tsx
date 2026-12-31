/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Data, "Edit tables" tab: six editable tables (Combinations, Papers, Teachers,
// Enrolment, Rooms, Courses offered) over the same stored documents the Import page writes.
// Every save re-runs the full plain-language validation; errors block saving.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DAY_NAMES,
  DATASET_KEYS,
  DatasetKey,
  Datasets,
  TimeGrid,
  ValidationIssue,
} from "@/lib/model/types";
import { loadData, saveData } from "@/lib/client/api";
import { Sort, SortValue, dayValue, nextSort, sortRows } from "@/lib/client/sort";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { DataTabs } from "@/components/SiteNav";
import { SortTh } from "@/components/SortTh";
import { ActionBar, FoldedList, Notice, Page, SavedNote, btnPrimary, btnSecondary } from "@/components/ui";

/* ---------- Column configuration drives the whole editor ---------- */

// "suggest" offers the values already used in that column, so spellings match
type ColKind = "text" | "int" | "bool" | "csv" | "day";
type Col = {
  key: string;
  label: string;
  kind: ColKind;
  width?: string;
  suggest?: boolean;
  hint?: string; // shown in the empty cell of an optional column
  more?: boolean; // rarely needed: only shown on request, so the table fits
};

const COLUMNS: Record<DatasetKey, Col[]> = {
  combinations: [
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "major", label: "Major (or ALL)", kind: "text", suggest: true },
    { key: "component", label: "Component", kind: "text", width: "w-28", suggest: true },
    { key: "compulsory", label: "Compulsory", kind: "bool", width: "w-20" },
    { key: "options", label: "Options (separate choices with commas)", kind: "csv" },
  ],
  papers: [
    { key: "subject", label: "Subject or Paper Name", kind: "text" },
    { key: "component", label: "Course Type", kind: "text", width: "w-24", suggest: true },
    { key: "department", label: "Department offered by", kind: "text", suggest: true },
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "sessionsPerWeek", label: "Sessions/wk", kind: "int", width: "w-20" },
    { key: "periodsPerSession", label: "Periods/session", kind: "int", width: "w-20" },
    { key: "roomType", label: "Room type", kind: "text", width: "w-24", suggest: true },
    { key: "title", label: "Paper title (optional)", kind: "text", more: true },
    { key: "maxGroup", label: "Largest group", kind: "int", width: "w-20", hint: "any", more: true },
    { key: "sameTime", label: "Same-time group", kind: "text", width: "w-28", suggest: true, hint: "none", more: true },
    { key: "fixedTimes", label: "Fixed times", kind: "text", width: "w-32", hint: "e.g. Mon 3", more: true },
  ],
  teachers: [
    { key: "initials", label: "Initials", kind: "text", width: "w-20" },
    { key: "name", label: "Name", kind: "text" },
    { key: "department", label: "Department", kind: "text", suggest: true },
    { key: "rank", label: "Rank", kind: "text", suggest: true },
    { key: "casMinPerWeek", label: "Min (CAS)", kind: "int", width: "w-20" },
    { key: "maxPerWeek", label: "Max", kind: "int", width: "w-16" },
    { key: "offDay", label: "P-Day (off-day)", kind: "day", width: "w-32" },
    { key: "multiDept", label: "Teaches other depts", kind: "bool", width: "w-20", more: true },
    { key: "otherDepartments", label: "Which depts", kind: "csv", hint: "any", more: true },
    { key: "papers", label: "Papers they can teach", kind: "csv", hint: "all", more: true },
    { key: "unavailable", label: "Unavailable times", kind: "text", width: "w-36", hint: "e.g. Mon 1-3", more: true },
    { key: "maxPerDay", label: "Max a day", kind: "int", width: "w-20", hint: "any", more: true },
    { key: "maxInRow", label: "Max in a row", kind: "int", width: "w-20", hint: "usual", more: true },
  ],
  enrolment: [
    { key: "semester", label: "Sem", kind: "int", width: "w-16" },
    { key: "major", label: "Major", kind: "text", suggest: true },
    { key: "component", label: "Component (blank = total)", kind: "text", suggest: true },
    { key: "option", label: "Option (blank = total)", kind: "text", suggest: true },
    { key: "students", label: "Students", kind: "int", width: "w-24" },
  ],
  rooms: [
    { key: "room", label: "Room", kind: "text" },
    { key: "capacity", label: "Capacity", kind: "int", width: "w-24" },
    { key: "type", label: "Type", kind: "text", width: "w-28", suggest: true },
    { key: "homeDepartments", label: "Home departments (get it first)", kind: "csv", hint: "none" },
    { key: "homeOnly", label: "Only for them", kind: "bool", width: "w-20" },
    { key: "unavailable", label: "Unavailable times", kind: "text", width: "w-36", hint: "e.g. Mon 1-3" },
  ],
  offerings: [
    { key: "department", label: "Department", kind: "text", suggest: true },
    { key: "component", label: "Course type it offers (ALL = whole department)", kind: "text", suggest: true },
    { key: "semesters", label: "Semesters", kind: "text", width: "w-32", hint: "every one" },
    { key: "minPerWeek", label: "Min classes/wk", kind: "int", width: "w-24", hint: "not set" },
  ],
};

const LABELS: Record<DatasetKey, string> = {
  combinations: "Combinations",
  papers: "Papers",
  teachers: "Teachers",
  enrolment: "Enrolment",
  rooms: "Rooms",
  offerings: "Courses offered",
};

type Row = Record<string, unknown>;
type Tables = Record<DatasetKey, Row[]>;

// What a cell sorts by. An empty cell, and a 0 that is shown as one, is a blank.
function sortValue(row: Row, col: Col): SortValue {
  const v = row[col.key];
  if (col.kind === "bool") return v ? 0 : 1; // ticked first
  if (Array.isArray(v)) return v.join(", ");
  if (v === undefined || v === null || (col.hint && v === 0)) return null;
  if (typeof v === "number") return v;
  return col.kind === "day" ? dayValue(String(v)) : String(v).trim();
}

// A sorted table: the row numbers in the order shown, worked out when the
// heading is clicked so that a row never moves away while it is being edited.
// Rows added since then are not listed, and come last.
type SortedTable = { sort: Sort; order: number[] };

function emptyRow(cols: Col[]): Row {
  const r: Row = {};
  cols.forEach((c) => {
    r[c.key] = c.kind === "int" ? 0 : c.kind === "bool" ? c.key === "compulsory" : c.kind === "csv" ? [] : "";
  });
  return r;
}

// The list is only split when typing stops: splitting on every keystroke would
// swallow the comma the moment it is typed.
function ListInput({
  value,
  onCommit,
  ...rest
}: { value: string[]; onCommit: (v: string[]) => void } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value"
>) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="text"
      value={typing ?? value.join(", ")}
      onChange={(e) => {
        setTyping(e.target.value);
        onCommit(e.target.value.split(",").map((s) => s.trim()).filter(Boolean));
      }}
      onBlur={() => setTyping(null)}
    />
  );
}

export default function DataPage() {
  const [tables, setTables] = useState<Tables | null>(null);
  const [active, setActive] = useState<DatasetKey>("combinations");
  const [dirty, setDirty] = useState(false);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState("");
  const [more, setMore] = useState(false); // show the rarely needed columns
  const [sorted, setSorted] = useState<Partial<Record<DatasetKey, SortedTable>>>({}); // view only
  const newRow = useRef(false);
  const tableEnd = useRef<HTMLTableSectionElement>(null);

  useUnsavedGuard(dirty);

  // after "+ Add row", bring the new row into view ready for typing
  useEffect(() => {
    if (!newRow.current) return;
    newRow.current = false;
    const input = tableEnd.current?.querySelector<HTMLInputElement>("tr:last-child input");
    input?.scrollIntoView({ block: "center" });
    input?.focus({ preventScroll: true });
  }, [tables]);

  async function reload() {
    const t = {} as Tables;
    for (const key of DATASET_KEYS) {
      t[key] = ((await loadData<Row[]>(`dataset:${key}`)) ?? []) as Row[];
    }
    setTables(t);
    setSorted({});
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

  if (!tables) return <Page title="Your data" />;

  function setCell(row: number, col: Col, raw: string | boolean | string[]) {
    setTables((t) => {
      if (!t) return t;
      const rows = t[active].map((r, i) => {
        if (i !== row) return r;
        let value: unknown = raw;
        if (col.kind === "int") value = Math.trunc(Number(raw) || 0);
        return { ...r, [col.key]: value };
      });
      return { ...t, [active]: rows };
    });
    setDirty(true);
    setMessage("");
  }

  function addRow() {
    newRow.current = true;
    setFind("");
    setTables((t) => t && { ...t, [active]: [...t[active], emptyRow(COLUMNS[active])] });
    setDirty(true);
  }

  function deleteRow(i: number) {
    setTables((t) => t && { ...t, [active]: t[active].filter((_, j) => j !== i) });
    setSorted((all) => {
      const s = all[active];
      if (!s) return all;
      const order = s.order.filter((j) => j !== i).map((j) => (j > i ? j - 1 : j));
      return { ...all, [active]: { ...s, order } };
    });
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
        setMore(true); // the problem may be in one of them
        setMessage("Not saved yet: fix the problems listed in red, then save again.");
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
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  function cellValue(row: Row, col: Col): string {
    const v = row[col.key];
    // in an optional column 0 means "no limit": show the hint instead
    return v === undefined || v === null || (col.hint && v === 0) ? "" : String(v);
  }

  const allCols = COLUMNS[active];
  const sort = sorted[active]?.sort ?? null;
  function onSort(by: string) {
    if (!tables) return;
    const next = nextSort(sort, by);
    const col = allCols.find((c) => c.key === by);
    const order = sortRows(
      tables[active].map((_, i) => i),
      next,
      (i) => (col ? sortValue(tables[active][i], col) : i) // no column: the row number
    );
    setSorted((all) => ({ ...all, [active]: next ? { sort: next, order } : undefined }));
  }
  const order = sorted[active]?.order ?? [];
  const inOrder = [...order, ...tables[active].map((_, i) => i).slice(order.length)];
  const cols = allCols.filter((c) => more || !c.more);
  const extraCols = allCols.filter((c) => c.more);
  const filled = (row: Row, c: Col) => {
    const v = row[c.key];
    return Array.isArray(v) ? v.length > 0 : Boolean(v);
  };
  const extraUsed = extraCols.some((c) => tables[active].some((row) => filled(row, c)));
  const needle = find.trim().toLowerCase();
  const matches = (row: Row, c: Col) => String(row[c.key] ?? "").toLowerCase().includes(needle);
  const visible = inOrder
    .map((i) => ({ row: tables[active][i], i }))
    .filter(
      ({ row }) =>
        !needle || allCols.some((c) => matches(row, c))
    );
  const hiddenMatch = needle !== "" && visible.some(({ row }) => !cols.some((c) => matches(row, c)));
  const describe = (x: ValidationIssue) => `${x.sheet}${x.row ? ` (row ${x.row - 1})` : ""}: ${x.message}`;
  const cellCls =
    "rounded-md border border-transparent bg-transparent px-2 py-1 placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:bg-white focus:outline-none";

  return (
    <Page title="Your data" intro="Click any cell to change it. Everything is checked when you save.">
      <DataTabs />

      <ActionBar>
        <button onClick={addRow} className={btnSecondary}>
          + Add row
        </button>
        {dirty ? (
          <>
            <button onClick={saveAll} disabled={busy} className={btnPrimary}>
              {busy ? "Saving…" : "Save all changes"}
            </button>
            <button
              onClick={() => {
                if (window.confirm("Discard every change since the last save?")) void reload();
              }}
              disabled={busy}
              className={btnSecondary}
            >
              Discard changes
            </button>
          </>
        ) : (
          <SavedNote />
        )}
        <input
          type="search"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={`Find in ${LABELS[active]}…`}
          aria-label={`Find in ${LABELS[active]}`}
          className="ml-auto w-52 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {message && <span className="w-full text-sm text-slate-700">{message}</span>}
      </ActionBar>

      {errors.length > 0 && (
        <Notice tone="error">
          <p className="font-semibold">
            {errors.length} problem{errors.length > 1 ? "s" : ""} must be fixed
          </p>
          <FoldedList items={errors.map(describe)} show={8} />
        </Notice>
      )}
      {warnings.length > 0 && (
        <Notice tone="warning">
          <p className="font-semibold">Worth knowing (saving is still allowed)</p>
          <FoldedList items={warnings.map(describe)} />
        </Notice>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {DATASET_KEYS.map((key) => (
          <button
            key={key}
            onClick={() => {
              setActive(key);
              setFind("");
            }}
            aria-pressed={active === key}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              active === key
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {LABELS[key]} <span className="opacity-70">{tables[key].length}</span>
          </button>
        ))}
        {extraCols.length > 0 && (
          <button
            onClick={() => {
              // never leave a table sorted by a column that is not shown
              if (more)
                setSorted((all) => {
                  const kept = { ...all };
                  for (const key of DATASET_KEYS)
                    if (COLUMNS[key].some((c) => c.more && c.key === kept[key]?.sort?.by)) delete kept[key];
                  return kept;
                });
              setMore(!more);
            }}
            aria-expanded={more}
            title={extraCols.map((c) => c.label).join(", ")}
            className="ml-auto px-1 text-sm font-medium text-indigo-700 hover:underline"
          >
            {more ? "Fewer columns" : `${extraCols.length} more columns${extraUsed ? " (some filled in)" : ""}`}
          </button>
        )}
      </div>
      {hiddenMatch && (
        <p className="mt-3 text-sm text-slate-600">
          Some of these rows match in a column that is not shown.{" "}
          <button onClick={() => setMore(true)} className="font-medium underline">
            Show all columns
          </button>
        </p>
      )}

      {cols
        .filter((c) => c.suggest)
        .map((c) => (
          <datalist key={`${active}-${c.key}`} id={`${active}-${c.key}`}>
            {[...new Set(tables[active].map((r) => String(r[c.key] ?? "").trim()))]
              .filter(Boolean)
              .sort()
              .map((v) => (
                <option key={v} value={v} />
              ))}
          </datalist>
        ))}

      {active === "offerings" && (
        <p className="mt-3 text-sm text-slate-600">
          Optional. List what a department offers and the least classes each course must get. A department with
          rows here offers only those: leave out IDC, and you are warned if any student is given its IDC.
        </p>
      )}

      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left">
              <SortTh
                by="#"
                sort={sort}
                onSort={onSort}
                className="w-14 whitespace-nowrap px-2 py-2 text-right text-xs font-normal text-slate-400"
              >
                #
              </SortTh>
              {cols.map((c) => (
                <SortTh
                  key={c.key}
                  by={c.key}
                  sort={sort}
                  onSort={onSort}
                  className="px-3 py-2 font-semibold text-slate-700"
                >
                  {c.label}
                </SortTh>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody ref={tableEnd}>
            {visible.length === 0 && (
              <tr>
                <td colSpan={cols.length + 2} className="px-3 py-6 text-center text-slate-500">
                  {needle ? `Nothing in ${LABELS[active]} matches “${find}”.` : "No rows yet. Add one, or upload a workbook."}
                </td>
              </tr>
            )}
            {visible.map(({ row, i }) => (
              <tr key={`${active}-${i}`} className="border-b border-slate-100 last:border-0">
                <td className="px-2 text-right text-xs text-slate-400">{i + 1}</td>
                {cols.map((col) => (
                  <td key={col.key} className="px-1.5 py-1">
                    {col.kind === "bool" ? (
                      <input
                        type="checkbox"
                        aria-label={col.label}
                        checked={Boolean(row[col.key])}
                        onChange={(e) => setCell(i, col, e.target.checked)}
                        className="ml-3 h-4 w-4 accent-indigo-600"
                      />
                    ) : col.kind === "csv" ? (
                      <ListInput
                        aria-label={col.label}
                        value={Array.isArray(row[col.key]) ? (row[col.key] as string[]) : []}
                        onCommit={(v) => setCell(i, col, v)}
                        placeholder={col.hint}
                        className={`w-full min-w-48 ${cellCls}`}
                      />
                    ) : col.kind === "day" ? (
                      <select
                        aria-label={col.label}
                        value={cellValue(row, col)}
                        onChange={(e) => setCell(i, col, e.target.value)}
                        className={`${col.width} ${cellCls}`}
                      >
                        {[...new Set(["", ...DAY_NAMES, cellValue(row, col)])].map((d) => (
                          <option key={d} value={d}>
                            {d || "None"}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={col.kind === "int" ? "number" : "text"}
                        aria-label={col.label}
                        placeholder={col.hint}
                        list={col.suggest ? `${active}-${col.key}` : undefined}
                        value={cellValue(row, col)}
                        onChange={(e) => setCell(i, col, e.target.value)}
                        className={`${col.width ?? "w-full min-w-32"} ${cellCls}`}
                      />
                    )}
                  </td>
                ))}
                <td className="px-1 text-center">
                  <button
                    onClick={() => deleteRow(i)}
                    title="Delete this row"
                    aria-label={`Delete row ${i + 1}`}
                    className="rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}
