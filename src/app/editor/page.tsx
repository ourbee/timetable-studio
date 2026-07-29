/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Stage 6: the timetable grid editor.
//
// Click a class chip to pick it up, click any cell to move it there. Every
// attempted move is checked against the same hard rules the solver used, and
// refusals are explained in plain language (tryMove). After every change the
// whole timetable is re-verified (verify) so clash warnings are always live.
// Sessions can be locked against accidental moves, parked off the grid, and
// the whole board can be saved as named versions and compared.

import { useEffect, useMemo, useState } from "react";
import {
  DATASET_KEYS,
  Datasets,
  GeneralSettings,
  TimeGrid,
  defaultGeneralSettings,
  defaultTimeGrid,
  normName,
} from "@/lib/model/types";
import type {
  Placement,
  Section,
  SolveInput,
  TimetableDraft,
  TimetableVersion,
} from "@/lib/solver/types";
import { loadData, saveData } from "@/lib/client/api";
import TimetableGrid, {
  Orientation,
  OrientationToggle,
} from "@/components/TimetableGrid";

type ViewKind = "cohort" | "department" | "room";
const ALL = "All — entire master table";
const MAX_VERSIONS = 12;

const keyOf = (p: { sectionId: string; session: number }) =>
  `${p.sectionId}#${p.session}`;

// section ids themselves contain "#" (paper#binNumber), so a key must be
// split at the LAST "#" — never with split("#")
const parseKey = (key: string) => {
  const i = key.lastIndexOf("#");
  return { sectionId: key.slice(0, i), session: Number(key.slice(i + 1)) };
};

type Notice = { kind: "ok" | "err" | "info"; text: string } | null;

type CellItem = {
  pl: Placement;
  section: Section;
  isStart: boolean;
  key: string;
  text: string;
};

export default function EditorPage() {
  /* ---------- loaded context ---------- */
  const [data, setData] = useState<Datasets | null>(null);
  const [grid, setGrid] = useState<TimeGrid | null>(null);
  const [general, setGeneral] = useState<GeneralSettings | null>(null);
  const [meta, setMeta] = useState<{ generatedAt: string; planWarnings: string[] } | null>(
    null
  );
  const [missingDraft, setMissingDraft] = useState(false);

  /* ---------- the board being edited ---------- */
  const [sections, setSections] = useState<Section[]>([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [unplaced, setUnplaced] = useState<{ sectionId: string; session: number }[]>([]);
  const [locks, setLocks] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);

  /* ---------- UI state ---------- */
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [viewKind, setViewKind] = useState<ViewKind>("cohort");
  const [entity, setEntity] = useState(ALL);
  const [orientation, setOrientation] = useState<Orientation>("days-across");
  const [saving, setSaving] = useState(false);

  /* ---------- versions ---------- */
  const [versions, setVersions] = useState<TimetableVersion[]>([]);
  const [versionName, setVersionName] = useState("");
  const [compareA, setCompareA] = useState("current");
  const [compareB, setCompareB] = useState("");
  const [compareOut, setCompareOut] = useState<string[] | null>(null);

  async function loadAll() {
    const g = (await loadData<TimeGrid>("time_grid")) ?? defaultTimeGrid();
    const gen =
      (await loadData<GeneralSettings>("general")) ?? defaultGeneralSettings();
    const d = {} as Datasets;
    for (const key of DATASET_KEYS) {
      (d as unknown as Record<string, unknown[]>)[key] =
        (await loadData<unknown[]>(`dataset:${key}`)) ?? [];
    }
    const draft = await loadData<TimetableDraft>("timetable:draft");
    if (!draft) {
      setMissingDraft(true);
      return;
    }
    setData(d);
    setGrid(g);
    setGeneral(gen);
    setMeta({ generatedAt: draft.generatedAt, planWarnings: draft.planWarnings });
    setSections(draft.sections);
    setPlacements(draft.placements);
    setUnplaced(draft.unplaced.map((u) => ({ sectionId: u.sectionId, session: u.session })));
    setLocks(new Set(draft.locks ?? []));
    setVersions((await loadData<TimetableVersion[]>("timetable:versions")) ?? []);
    setDirty(false);
    setSelected(null);
  }

  useEffect(() => {
    // initial load from the server on mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, []);

  // warn before leaving with unsaved edits
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  /* ---------- derived ---------- */

  const sectionById = useMemo(
    () => new Map(sections.map((s) => [s.id, s])),
    [sections]
  );

  const [input, setInput] = useState<SolveInput | null>(null);
  const [violations, setViolations] = useState<string[]>([]);

  // buildEnvironment + verify come from lazily-imported solver modules
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!data || !grid || !general || sections.length === 0) return;
      const { buildEnvironment } = await import("@/lib/solver/plan");
      const { verify } = await import("@/lib/solver/engine");
      const inp = buildEnvironment(sections, data, grid, general);
      if (cancelled) return;
      setInput(inp);
      setViolations(verify(inp, placements));
    })();
    return () => {
      cancelled = true;
    };
  }, [data, grid, general, sections, placements]);

  const entities = useMemo(() => {
    if (viewKind === "room") {
      return [...new Set(placements.map((p) => p.room))].sort();
    }
    if (viewKind === "department") {
      return [...new Set(sections.map((s) => s.department))].sort();
    }
    const set = new Map<string, string>();
    sections.forEach((s) =>
      s.claims.forEach((c) =>
        set.set(`${c.semester}|${normName(c.major)}`, `Sem ${c.semester} · ${c.major}`)
      )
    );
    return [...set.values()].sort();
  }, [sections, placements, viewKind]);

  const shownEntity =
    entity === ALL ? ALL : entities.includes(entity) ? entity : (entities[0] ?? "");

  const cells = useMemo(() => {
    const out = new Map<string, CellItem[]>();
    if (!grid) return out;
    placements.forEach((p) => {
      const s = sectionById.get(p.sectionId);
      if (!s) return;
      let match = false;
      let text = "";
      if (shownEntity === ALL) {
        match = true;
        text = `${s.label} · ${s.department} · ${p.room}`;
      } else if (viewKind === "room") {
        match = p.room === shownEntity;
        text = `${s.label} · ${s.department}`;
      } else if (viewKind === "department") {
        match = s.department === shownEntity;
        text = `${s.label} · ${p.room}`;
      } else {
        match = s.claims.some((c) => `Sem ${c.semester} · ${c.major}` === shownEntity);
        text = `${s.label} · ${p.room}`;
      }
      if (!match) return;
      for (let k = 0; k < s.periodsPerSession; k++) {
        const cellKey = `${p.day}|${p.period + k}`;
        const list = out.get(cellKey) ?? [];
        list.push({ pl: p, section: s, isStart: k === 0, key: keyOf(p), text });
        out.set(cellKey, list);
      }
    });
    return out;
  }, [placements, sectionById, grid, shownEntity, viewKind]);

  const selectedPlacement = selected
    ? (placements.find((p) => keyOf(p) === selected) ?? null)
    : null;
  const selectedSection = selected
    ? (sectionById.get(parseKey(selected).sectionId) ?? null)
    : null;

  const [roomOptions, setRoomOptions] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!input || !selectedPlacement) {
        setRoomOptions([]);
        return;
      }
      const { roomChoicesAt } = await import("@/lib/solver/engine");
      const rooms = roomChoicesAt(input, placements, selectedPlacement);
      if (!cancelled) setRoomOptions(rooms);
    })();
    return () => {
      cancelled = true;
    };
  }, [input, selectedPlacement, placements]);

  /* ---------- actions ---------- */

  function selectChip(item: CellItem) {
    if (locks.has(item.key)) {
      setNotice({
        kind: "info",
        text: `“${item.section.label}” is locked — unlock it below the grid if you really want to move it.`,
      });
      setSelected(item.key);
      return;
    }
    setSelected(item.key);
    setNotice({
      kind: "info",
      text: `Picked up “${item.section.label}”. Now click any cell to move it there, or use the panel below.`,
    });
  }

  async function cellClick(day: string, period: number) {
    if (!selected || !input) {
      setNotice({
        kind: "info",
        text: "First click a class chip (or an unplaced class) to pick it up, then click a destination cell.",
      });
      return;
    }
    const { sectionId, session } = parseKey(selected);
    const section = sectionById.get(sectionId);
    if (!section) return;
    if (locks.has(selected)) {
      setNotice({ kind: "err", text: `“${section.label}” is locked. Unlock it first.` });
      return;
    }
    const current = placements.find((p) => keyOf(p) === selected);
    if (current && current.day === day && current.period === period) {
      setSelected(null);
      setNotice(null);
      return;
    }
    const { tryMove } = await import("@/lib/solver/engine");
    const check = tryMove(input, placements, { sectionId, session }, { day, period });
    if (!check.ok) {
      setNotice({
        kind: "err",
        text: `Can’t put “${section.label}” at ${day} P${period}: ${check.reason}.`,
      });
      return;
    }
    const moved: Placement = { sectionId, session, day, period, room: check.room };
    setPlacements((pls) => [...pls.filter((p) => keyOf(p) !== selected), moved]);
    setUnplaced((u) => u.filter((x) => keyOf(x) !== selected));
    setDirty(true);
    setSelected(null);
    setNotice({
      kind: "ok",
      text: `Moved “${section.label}” to ${day} P${period} (room ${check.room}).`,
    });
  }

  function toggleLock(key: string) {
    setLocks((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setDirty(true);
  }

  function unplaceSelected() {
    if (!selectedPlacement || !selectedSection) return;
    setPlacements((pls) => pls.filter((p) => p !== selectedPlacement));
    setUnplaced((u) => [
      ...u,
      { sectionId: selectedPlacement.sectionId, session: selectedPlacement.session },
    ]);
    setDirty(true);
    setSelected(null);
    setNotice({
      kind: "info",
      text: `“${selectedSection.label}” parked under Unplaced classes. Click it there, then a cell, to bring it back.`,
    });
  }

  function changeRoom(room: string) {
    if (!selectedPlacement) return;
    setPlacements((pls) =>
      pls.map((p) => (p === selectedPlacement ? { ...p, room } : p))
    );
    setDirty(true);
    setNotice({
      kind: "ok",
      text: `Room changed to ${room} for “${selectedSection?.label}”.`,
    });
  }

  async function saveDraft() {
    if (!meta || !input) return;
    setSaving(true);
    try {
      const { softScore } = await import("@/lib/solver/engine");
      const draft: TimetableDraft = {
        generatedAt: meta.generatedAt,
        editedAt: new Date().toISOString(),
        sections,
        placements,
        unplaced: unplaced.map((u) => ({ ...u, reasons: {} })),
        softScore: softScore(input, placements),
        planWarnings: meta.planWarnings,
        locks: [...locks],
      };
      const r = await saveData("timetable:draft", draft);
      if (r.ok) {
        setDirty(false);
        setNotice({ kind: "ok", text: "Timetable saved." });
      } else {
        setNotice({ kind: "err", text: `Not saved: ${r.error}` });
      }
    } finally {
      setSaving(false);
    }
  }

  /* ---------- versions ---------- */

  async function persistVersions(next: TimetableVersion[]) {
    const r = await saveData("timetable:versions", next);
    if (r.ok) setVersions(next);
    else setNotice({ kind: "err", text: `Versions not saved: ${r.error}` });
    return r.ok;
  }

  async function saveVersion() {
    if (versions.length >= MAX_VERSIONS) {
      setNotice({
        kind: "err",
        text: `You already have ${MAX_VERSIONS} versions — delete one first.`,
      });
      return;
    }
    const name =
      versionName.trim() ||
      `Version ${versions.length + 1} (${new Date().toLocaleDateString()})`;
    const v: TimetableVersion = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      savedAt: new Date().toISOString(),
      sections,
      placements,
      locks: [...locks],
    };
    if (await persistVersions([...versions, v])) {
      setVersionName("");
      setNotice({ kind: "ok", text: `Saved current timetable as “${name}”.` });
    }
  }

  function loadVersion(v: TimetableVersion) {
    setSections(v.sections);
    setPlacements(v.placements);
    setLocks(new Set(v.locks));
    const placed = new Set(v.placements.map(keyOf));
    const miss: { sectionId: string; session: number }[] = [];
    v.sections.forEach((s) => {
      for (let i = 0; i < s.sessionsPerWeek; i++) {
        if (!placed.has(`${s.id}#${i}`)) miss.push({ sectionId: s.id, session: i });
      }
    });
    setUnplaced(miss);
    setDirty(true);
    setSelected(null);
    setCompareOut(null);
    setNotice({
      kind: "info",
      text: `Loaded “${v.name}” onto the board. Press “Save timetable” to make it the live draft.`,
    });
  }

  function snapshotOf(id: string): { name: string; sections: Section[]; placements: Placement[] } | null {
    if (id === "current") return { name: "the current board", sections, placements };
    const v = versions.find((x) => x.id === id);
    return v ? { name: `“${v.name}”`, sections: v.sections, placements: v.placements } : null;
  }

  function runCompare() {
    const a = snapshotOf(compareA);
    const b = snapshotOf(compareB);
    if (!a || !b) return;
    const labels = new Map<string, string>();
    [...a.sections, ...b.sections].forEach((s) => {
      for (let i = 0; i < s.sessionsPerWeek; i++) {
        const suffix = s.sessionsPerWeek > 1 ? ` (class ${i + 1} of ${s.sessionsPerWeek})` : "";
        labels.set(`${s.id}#${i}`, `${s.label}${suffix}`);
      }
    });
    const mapA = new Map(a.placements.map((p) => [keyOf(p), p]));
    const mapB = new Map(b.placements.map((p) => [keyOf(p), p]));
    const out: string[] = [];
    const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
    [...allKeys].sort().forEach((k) => {
      const pa = mapA.get(k);
      const pb = mapB.get(k);
      const label = labels.get(k) ?? k;
      if (pa && pb) {
        if (pa.day !== pb.day || pa.period !== pb.period) {
          out.push(
            `${label}: ${pa.day} P${pa.period} (${pa.room}) → ${pb.day} P${pb.period} (${pb.room})`
          );
        } else if (pa.room !== pb.room) {
          out.push(`${label}: same time, room ${pa.room} → ${pb.room}`);
        }
      } else if (pa && !pb) {
        out.push(`${label}: on the timetable in ${a.name}, missing in ${b.name}`);
      } else if (!pa && pb) {
        out.push(`${label}: missing in ${a.name}, placed in ${b.name}`);
      }
    });
    setCompareOut(out);
  }

  /* ---------- render ---------- */

  if (missingDraft) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Timetable Editor</h1>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          There is no draft timetable yet — go to the Generate page and press
          “Generate draft timetable” first.
        </p>
      </main>
    );
  }

  if (!grid || !meta) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Timetable Editor</h1>
        <p className="mt-4 text-slate-500">Loading the draft…</p>
      </main>
    );
  }

  const noticeColors =
    notice?.kind === "ok"
      ? "bg-emerald-50 text-emerald-800"
      : notice?.kind === "err"
        ? "bg-red-50 text-red-800"
        : "bg-sky-50 text-sky-800";

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Timetable Editor</h1>
      <p className="mt-1 text-slate-600">
        Click a class to pick it up, then click any cell to move it. Every move is
        checked against the hard rules; anything impossible is refused with the reason.
      </p>

      {/* live verification */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {violations.length === 0 ? (
          <p className="text-sm font-medium text-emerald-700">
            ✓ No clashes — every hard rule holds across the whole timetable.
          </p>
        ) : (
          <div className="text-sm text-red-800">
            <p className="font-semibold">
              ⚠ {violations.length} clash{violations.length > 1 ? "es" : ""} on the board
              (usually means the data changed after this draft was generated):
            </p>
            <ul className="mt-1 list-disc pl-5">
              {violations.slice(0, 8).map((v, i) => (
                <li key={i}>{v}</li>
              ))}
              {violations.length > 8 && <li>…and {violations.length - 8} more.</li>}
            </ul>
          </div>
        )}
      </section>

      {/* view controls */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">View:</h2>
          {(["cohort", "department", "room"] as ViewKind[]).map((k) => (
            <button
              key={k}
              onClick={() => setViewKind(k)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium capitalize ${
                viewKind === k && shownEntity !== ALL
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              {k}
            </button>
          ))}
          <select
            value={shownEntity}
            onChange={(e) => setEntity(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value={ALL}>{ALL}</option>
            {entities.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
          <OrientationToggle value={orientation} onChange={setOrientation} />
          <span className="grow" />
          <button
            onClick={saveDraft}
            disabled={!dirty || saving}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {saving ? "Saving…" : dirty ? "Save timetable" : "Saved ✓"}
          </button>
          <button
            onClick={() => void loadAll()}
            disabled={!dirty}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            Discard changes
          </button>
        </div>

        {notice && (
          <p className={`mt-3 rounded-lg px-4 py-2.5 text-sm ${noticeColors}`}>
            {notice.text}
          </p>
        )}

        <div className="mt-4">
          <TimetableGrid
            grid={grid}
            orientation={orientation}
            items={cells}
            onCellClick={(d, p) => void cellClick(d, p)}
            cellClass={() => (selected ? "bg-indigo-50/40" : "")}
            renderItem={(item) =>
              item.isStart ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    selectChip(item);
                  }}
                  className={`mb-1 block w-full rounded px-1.5 py-1 text-left ${
                    selected === item.key
                      ? "bg-indigo-600 text-white ring-2 ring-indigo-300"
                      : locks.has(item.key)
                        ? "bg-slate-200 text-slate-600"
                        : "bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                  }`}
                >
                  {locks.has(item.key) && "🔒 "}
                  {item.text}
                </button>
              ) : (
                <span className="mb-1 block rounded bg-indigo-50/60 px-1.5 py-1 italic text-indigo-400">
                  ↳ {item.section.label} (contd.)
                </span>
              )
            }
          />
        </div>

        {/* selected class panel */}
        {selected && selectedSection && (
          <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 text-sm">
            <p className="font-semibold text-slate-800">
              {selectedSection.label}{" "}
              <span className="font-normal text-slate-500">
                · {selectedSection.department} · Sem {selectedSection.semester} ·{" "}
                {selectedSection.periodsPerSession > 1
                  ? `${selectedSection.periodsPerSession} periods long`
                  : "1 period"}
                {selectedPlacement
                  ? ` · now at ${selectedPlacement.day} P${selectedPlacement.period} in ${selectedPlacement.room}`
                  : " · currently unplaced"}
              </span>
            </p>
            <p className="mt-1 text-slate-600">
              Students:{" "}
              {selectedSection.claims
                .map(
                  (c) =>
                    `Sem ${c.semester} ${c.major} (${c.component}: ${c.option}${c.part ? `, part ${c.part}` : ""})`
                )
                .join("; ")}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {selectedPlacement && roomOptions.length > 0 && (
                <label className="flex items-center gap-2">
                  <span className="text-slate-600">Room:</span>
                  <select
                    value={selectedPlacement.room}
                    onChange={(e) => changeRoom(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {roomOptions.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
              )}
              <button
                onClick={() => toggleLock(selected)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {locks.has(selected) ? "🔓 Unlock" : "🔒 Lock in place"}
              </button>
              {selectedPlacement && (
                <button
                  onClick={unplaceSelected}
                  disabled={locks.has(selected)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Take off the grid
                </button>
              )}
              <button
                onClick={() => {
                  setSelected(null);
                  setNotice(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* unplaced tray */}
        {unplaced.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">
              Unplaced classes ({unplaced.length}) — click one, then click a cell to
              place it:
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {unplaced.map((u) => {
                const s = sectionById.get(u.sectionId);
                const k = keyOf(u);
                return (
                  <button
                    key={k}
                    onClick={() => {
                      setSelected(k);
                      setNotice({
                        kind: "info",
                        text: `Picked up “${s?.label}”. Click a cell in the grid to place it.`,
                      });
                    }}
                    className={`rounded px-2 py-1 text-xs font-medium ${
                      selected === k
                        ? "bg-indigo-600 text-white ring-2 ring-indigo-300"
                        : "bg-white text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100"
                    }`}
                  >
                    {s?.label ?? u.sectionId}
                    {s && s.sessionsPerWeek > 1 ? ` (class ${u.session + 1})` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* versions */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Saved versions</h2>
        <p className="mt-1 text-sm text-slate-600">
          Keep snapshots of the timetable (for example “Before the Chemistry swap”), go
          back to any of them, or compare two to see exactly what changed.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={versionName}
            onChange={(e) => setVersionName(e.target.value)}
            placeholder="Name this version (optional)"
            className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            onClick={() => void saveVersion()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Save current as version
          </button>
        </div>

        {versions.length > 0 && (
          <>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="font-medium text-slate-800">{v.name}</span>
                  <span className="text-slate-400">
                    {new Date(v.savedAt).toLocaleString()} · {v.placements.length} classes
                  </span>
                  <span className="grow" />
                  <button
                    onClick={() => loadVersion(v)}
                    className="rounded-lg border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Load onto board
                  </button>
                  <button
                    onClick={() => void persistVersions(versions.filter((x) => x.id !== v.id))}
                    className="rounded-lg border border-red-200 px-3 py-1 font-medium text-red-700 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-sm">
              <span className="font-medium text-slate-700">Compare</span>
              <select
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5"
              >
                <option value="current">Current board</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <span className="text-slate-500">with</span>
              <select
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5"
              >
                <option value="">— choose —</option>
                <option value="current">Current board</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <button
                onClick={runCompare}
                disabled={!compareB || compareA === compareB}
                className="rounded-lg bg-slate-700 px-3 py-1.5 font-medium text-white hover:bg-slate-600 disabled:opacity-40"
              >
                Compare
              </button>
            </div>
            {compareOut !== null && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                {compareOut.length === 0 ? (
                  <p className="text-slate-600">No differences — the two are identical.</p>
                ) : (
                  <>
                    <p className="font-medium text-slate-700">
                      {compareOut.length} difference{compareOut.length > 1 ? "s" : ""}:
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-slate-700">
                      {compareOut.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
