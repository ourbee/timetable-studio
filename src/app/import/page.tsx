/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Data, "Upload & backup" tab: download the workbook templates, upload a filled one,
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
import { DataTabs } from "@/components/SiteNav";
import { FoldedList, Notice, Page, btnPrimary, btnSecondary, card } from "@/components/ui";

type StoredInfo = Record<DatasetKey, { count: number; updatedAt: string | null }>;

const SHEET_LABELS: Record<DatasetKey, string> = {
  combinations: "Combinations",
  papers: "Papers",
  teachers: "Teachers",
  enrolment: "Enrolment",
  rooms: "Rooms",
  offerings: "Courses offered",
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

  const describe = (x: ValidationIssue) => `${x.sheet}${x.row ? ` (row ${x.row})` : ""}: ${x.message}`;
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  async function saveAll() {
    if (!pending) return;
    setBusy("save");
    setMessage("Saving…");
    try {
      for (const key of DATASET_KEYS) {
        if (!pending[key]) continue; // an older workbook without this sheet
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
      // take only what this app stores, and only in the shape it expects
      const known = Object.entries(data as Record<string, unknown>).filter(([key, v]) =>
        key.startsWith("dataset:") || key === "timetable:versions"
          ? Array.isArray(v) &&
            (key === "timetable:versions" || (DATASET_KEYS as readonly string[]).includes(key.slice(8)))
          : ["time_grid", "general", "timetable:draft", "timetable:assignments"].includes(key) &&
            v !== null &&
            typeof v === "object"
      );
      if (known.length === 0) {
        setMessage("That file is not a Timetable Studio backup. Nothing was changed.");
        return;
      }
      const when = typeof parsed.exportedAt === "string" ? ` from ${new Date(parsed.exportedAt).toLocaleString()}` : "";
      const hasWork = Object.keys(await loadAllData()).length > 0;
      if (
        hasWork &&
        !window.confirm(
          `Restore the backup${when}? It replaces the data, settings and timetable now in this browser. Download a backup first if you want to keep them.`
        )
      ) {
        setMessage("Restore cancelled. Nothing was changed.");
        return;
      }
      const r = await saveAllData(Object.fromEntries(known));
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
    <Page title="Your data" intro="Fill in one Excel workbook and upload it, or type straight into the tables.">
      <DataTabs />

      <section className={`${card} mt-5`}>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="font-semibold">1 · Get the workbook</h2>
            <p className="mt-1 text-sm text-slate-600">
              Five sheets: Combinations, Papers, Teachers, Enrolment and Rooms, plus an optional one for the courses
              each department offers. A READ&nbsp;ME sheet explains every column.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => download("blank")} disabled={busy !== ""} className={btnSecondary}>
                {busy === "blank" ? "Preparing…" : "Blank template"}
              </button>
              <button onClick={() => download("example")} disabled={busy !== ""} className={btnSecondary}>
                {busy === "example" ? "Preparing…" : "Filled sample"}
              </button>
            </div>
          </div>
          <div>
            <h2 className="font-semibold">2 · Upload it</h2>
            <p className="mt-1 text-sm text-slate-600">
              You see a report first. Nothing is stored until you press Save.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => fileRef.current?.click()} disabled={busy !== ""} className={btnPrimary}>
                {busy === "parse" ? "Reading workbook…" : "Choose workbook (.xlsx)"}
              </button>
              <button onClick={loadExample} disabled={busy !== ""} className={btnSecondary}>
                {busy === "example-load" ? "Loading…" : "Try with sample data"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = ""; // so a corrected file of the same name can be chosen again
                  if (f) void onFile(f);
                }}
              />
            </div>
          </div>
        </div>
        {sheetProblems.length > 0 && (
          <Notice tone="error">
            <FoldedList items={sheetProblems} show={8} />
          </Notice>
        )}
      </section>

      {message && (
        <Notice tone="info">
          {message}
        </Notice>
      )}

      {pending && (
        <section className={`${card} mt-4`}>
          <h2 className="text-lg font-semibold">3 · Review &amp; save</h2>
          <p className="mt-1 text-sm text-slate-600">
            From <span className="font-medium">{pendingSource}</span>:
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
            {DATASET_KEYS.map((key) => (
              <div key={key} className="rounded-lg bg-slate-50 px-3 py-2 text-center">
                <div className="text-xl font-bold text-slate-800">{pending[key]?.length ?? "–"}</div>
                <div className="text-xs text-slate-500">{SHEET_LABELS[key]} {pending[key] ? "rows" : "(kept as it is)"}</div>
              </div>
            ))}
          </div>

          {errors.length > 0 && (
            <Notice tone="error">
              <p className="font-semibold">
                {errors.length} problem{errors.length > 1 ? "s" : ""} to fix in the workbook before saving
              </p>
              <FoldedList items={errors.map(describe)} show={10} />
            </Notice>
          )}
          {warnings.length > 0 && (
            <Notice tone="warning">
              <p className="font-semibold">Worth knowing (saving is still allowed)</p>
              <FoldedList items={warnings.map(describe)} />
            </Notice>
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
            {busy === "save" ? "Saving…" : "Save this data"}
          </button>
          {errors.length > 0 && (
            <span className="ml-3 text-sm text-slate-500">
              Fix the red problems in the workbook and upload again.
            </span>
          )}
        </section>
      )}

      <section className={`${card} mt-4`}>
        <h2 className="font-semibold">Saved in this browser</h2>
        {!stored ? (
          <p className="mt-2 text-sm text-slate-500">Checking…</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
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
          Your work stays in <strong>this browser only</strong>; nobody else can see it. Download a backup to keep
          it safe or to move it to another computer.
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

    </Page>
  );
}
