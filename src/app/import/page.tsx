/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Import & Data: download the workbook templates, upload a filled one,
// see the validation report and a preview, then save — plus a one-click
// JSON backup of everything stored.

import { useEffect, useRef, useState } from "react";
import {
  DATASET_KEYS,
  DatasetKey,
  Datasets,
  TimeGrid,
  ValidationIssue,
} from "@/lib/model/types";
import {
  loadData,
  loadUpdatedAt,
  loadAllData,
  saveAllData,
  saveData,
  downloadBlob,
} from "@/lib/client/api";

type StoredInfo = Record<DatasetKey, { count: number; updatedAt: string | null }>;

const SHEET_LABELS: Record<DatasetKey, string> = {
  combinations: "Combinations",
  papers: "Papers",
  teachers: "Teachers",
  enrolment: "Enrolment",
  rooms: "Rooms",
};

export default function ImportPage() {
  const [stored, setStored] = useState<StoredInfo | null>(null);
  const [pending, setPending] = useState<Datasets | null>(null);
  const [pendingSource, setPendingSource] = useState("");
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [sheetProblems, setSheetProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLInputElement>(null);

  async function refreshStored() {
    const info = {} as StoredInfo;
    for (const key of DATASET_KEYS) {
      const value = await loadData<unknown[]>(`dataset:${key}`);
      info[key] = {
        count: Array.isArray(value) ? value.length : 0,
        updatedAt: await loadUpdatedAt(`dataset:${key}`),
      };
    }
    setStored(info);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from browser storage
    void refreshStored();
  }, []);

  async function download(kind: "blank" | "example") {
    setBusy(kind);
    try {
      const { buildTemplateWorkbook } = await import("@/lib/xlsx/template");
      const { sampleDatasets } = await import("@/lib/demo/sample");
      const blob = await buildTemplateWorkbook(kind === "example" ? sampleDatasets() : null);
      downloadBlob(
        blob,
        kind === "example" ? "timetable-studio-SAMPLE.xlsx" : "timetable-studio-template.xlsx"
      );
    } finally {
      setBusy("");
    }
  }

  async function validateAndStage(data: Datasets, source: string) {
    const { validateDatasets } = await import("@/lib/model/validate");
    const grid = await loadData<TimeGrid>("time_grid");
    setIssues(validateDatasets(data, grid));
    setPending(data);
    setPendingSource(source);
    setMessage("");
  }

  async function onFile(file: File) {
    setBusy("parse");
    setSheetProblems([]);
    setPending(null);
    try {
      const { parseWorkbook } = await import("@/lib/xlsx/parse");
      const { data, problems } = await parseWorkbook(await file.arrayBuffer());
      setSheetProblems(problems);
      await validateAndStage(data, file.name);
    } catch {
      setSheetProblems([
        "That file could not be read as an Excel workbook (.xlsx). Please upload the filled template.",
      ]);
    } finally {
      setBusy("");
    }
  }

  async function loadExample() {
    setBusy("example-load");
    setSheetProblems([]);
    try {
      const { sampleDatasets } = await import("@/lib/demo/sample");
      await validateAndStage(sampleDatasets(), "the built-in sample data");
    } finally {
      setBusy("");
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  async function saveAll() {
    if (!pending) return;
    setBusy("save");
    setMessage("Saving…");
    try {
      for (const key of DATASET_KEYS) {
        const r = await saveData(`dataset:${key}`, pending[key]);
        if (!r.ok) {
          setMessage(`Could not save ${SHEET_LABELS[key]}: ${r.error}`);
          return;
        }
      }
      setMessage("All data saved ✓");
      setPending(null);
      setIssues([]);
      await refreshStored();
    } finally {
      setBusy("");
    }
  }

  async function backup() {
    const data = await loadAllData();
    downloadBlob(
      new Blob(
        [
          JSON.stringify(
            { app: "timetable-studio", exportedAt: new Date().toISOString(), data },
            null,
            2
          ),
        ],
        { type: "application/json" }
      ),
      `timetable-studio-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    setMessage("Backup downloaded ✓ — keep this file safe.");
  }

  async function onRestoreFile(file: File) {
    setBusy("restore");
    setMessage("Restoring…");
    try {
      const parsed = JSON.parse(await file.text());
      const data =
        parsed && typeof parsed === "object" && parsed.data ? parsed.data : parsed;
      if (!data || typeof data !== "object") {
        setMessage("That file is not a Timetable Studio backup.");
        return;
      }
      const r = await saveAllData(data as Record<string, unknown>);
      if (!r.ok) {
        setMessage(`Restore stopped: ${r.error}`);
        return;
      }
      await refreshStored();
      setMessage(
        `Restored ${r.count} item${r.count === 1 ? "" : "s"} into this browser ✓`
      );
    } catch {
      setMessage("That file could not be read as a backup (.json).");
    } finally {
      setBusy("");
      if (restoreRef.current) restoreRef.current.value = "";
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Import &amp; Data</h1>
      <p className="mt-1 text-slate-600">
        Fill the workbook, upload it, review the report, save. Your college&apos;s
        structure lives here — nothing is hard-coded.
      </p>

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">1 · Get the workbook</h2>
        <p className="mt-1 text-sm text-slate-600">
          One Excel file, five sheets (Combinations, Papers, Teachers, Enrolment, Rooms),
          with a READ&nbsp;ME sheet explaining every column.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            onClick={() => download("blank")}
            disabled={busy !== ""}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {busy === "blank" ? "Preparing…" : "Download blank template"}
          </button>
          <button
            onClick={() => download("example")}
            disabled={busy !== ""}
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-40"
          >
            {busy === "example" ? "Preparing…" : "Download filled sample"}
          </button>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">2 · Upload your filled workbook</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
            className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-indigo-500"
          />
          <span className="text-sm text-slate-400">or</span>
          <button
            onClick={loadExample}
            disabled={busy !== ""}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {busy === "example-load" ? "Loading…" : "Try with the sample data"}
          </button>
        </div>
        {busy === "parse" && <p className="mt-3 text-sm text-slate-500">Reading workbook…</p>}
        {sheetProblems.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-lg bg-red-50 p-4 text-sm text-red-800">
            {sheetProblems.map((p, i) => (
              <li key={i}>✕ {p}</li>
            ))}
          </ul>
        )}
      </section>

      {pending && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">3 · Review &amp; save</h2>
          <p className="mt-1 text-sm text-slate-600">
            From <span className="font-medium">{pendingSource}</span>:
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {DATASET_KEYS.map((key) => (
              <div key={key} className="rounded-lg bg-slate-50 px-3 py-2 text-center">
                <div className="text-xl font-bold text-slate-800">{pending[key].length}</div>
                <div className="text-xs text-slate-500">{SHEET_LABELS[key]} rows</div>
              </div>
            ))}
          </div>

          {errors.length > 0 && (
            <div className="mt-4 rounded-lg bg-red-50 p-4">
              <p className="text-sm font-semibold text-red-800">
                {errors.length} problem{errors.length > 1 ? "s" : ""} must be fixed before saving:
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
                {warnings.length} thing{warnings.length > 1 ? "s" : ""} worth knowing (saving is still allowed):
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

          {errors.length === 0 && warnings.length === 0 && (
            <p className="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              No problems found.
            </p>
          )}

          <button
            onClick={saveAll}
            disabled={errors.length > 0 || busy !== ""}
            className="mt-4 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {busy === "save" ? "Saving…" : "Save all"}
          </button>
          {errors.length > 0 && (
            <span className="ml-3 text-sm text-slate-500">
              Fix the red problems in the workbook and upload again.
            </span>
          )}
        </section>
      )}

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Currently stored</h2>
        {!stored ? (
          <p className="mt-2 text-sm text-slate-500">Checking…</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {DATASET_KEYS.map((key) => (
              <div key={key} className="rounded-lg bg-slate-50 px-3 py-2 text-center">
                <div className="text-xl font-bold text-slate-800">{stored[key].count}</div>
                <div className="text-xs text-slate-500">{SHEET_LABELS[key]}</div>
                <div className="mt-1 text-[10px] text-slate-400">
                  {stored[key].updatedAt
                    ? new Date(stored[key].updatedAt!).toLocaleDateString()
                    : "not yet saved"}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-4 text-sm text-slate-600">
          Your work is saved in <strong>this browser only</strong> — private to
          you, and never shared with other users. Download a backup to keep it
          safe or to move it to another computer, and restore it here.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            onClick={backup}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Download backup (JSON)
          </button>
          <button
            onClick={() => restoreRef.current?.click()}
            disabled={busy !== ""}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {busy === "restore" ? "Restoring…" : "Restore from backup"}
          </button>
          <input
            ref={restoreRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onRestoreFile(f);
            }}
          />
        </div>
      </section>

      {message && <p className="mt-4 text-sm font-medium text-slate-700">{message}</p>}
    </main>
  );
}
