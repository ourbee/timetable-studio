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
// whole timetable is re-verified (findClashes) so clash warnings are always
// live, and every clash comes with suggested ways out (suggest.ts).
// Sessions can be locked against accidental moves, parked off the grid, and
// the whole board can be saved as named versions and compared.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type {
  AssignmentsDoc,
  Placement,
  Section,
  SolveInput,
  TimetableDraft,
  TimetableVersion,
} from "@/lib/solver/types";
import type { Clash, MoveCheck } from "@/lib/solver/engine";
import { loadData, saveData } from "@/lib/client/api";
import { Workspace, loadWorkspace } from "@/lib/client/workspace";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { BoardView, chipFor, entitiesOf, gridForView } from "@/lib/client/boardView";
import { useOrientation } from "@/lib/client/useOrientation";
import TimetableGrid from "@/components/TimetableGrid";
import ViewPicker from "@/components/ViewPicker";
import ClashList, { Idea } from "@/components/ClashList";
import {
  ActionBar,
  Fold,
  FoldedList,
  Notice as NoticeBox,
  Page,
  SavedNote,
  btnDanger,
  btnPrimary,
  btnSecondary,
  card,
} from "@/components/ui";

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
  title: string;
  detail: string;
};

// one step of Undo
type Board = {
  placements: Placement[];
  unplaced: { sectionId: string; session: number }[];
  locks: Set<string>;
  teachers: Record<string, string>;
  saved: boolean; // the board as it was last saved
};

export default function EditorPage() {
  /* ---------- loaded context ---------- */
  const [work, setWork] = useState<Workspace | null>(null);
  const [meta, setMeta] = useState<Pick<
    TimetableDraft,
    "generatedAt" | "planWarnings" | "dataStamp"
  > | null>(null);
  const [missingDraft, setMissingDraft] = useState(false);

  /* ---------- the board being edited ---------- */
  const [sections, setSections] = useState<Section[]>([]);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [unplaced, setUnplaced] = useState<{ sectionId: string; session: number }[]>([]);
  const [locks, setLocks] = useState<Set<string>>(new Set());
  // initials by weekly class, from the Teachers page; a suggestion may change them
  const [teachers, setTeachers] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [history, setHistory] = useState<Board[]>([]);

  /* ---------- UI state ---------- */
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [view, setView] = useState<BoardView>("cohort");
  const [entity, setEntity] = useState("");
  const [orientation, setOrientation] = useOrientation();
  const [saving, setSaving] = useState(false);

  /* ---------- versions ---------- */
  const [versions, setVersions] = useState<TimetableVersion[]>([]);
  const [versionName, setVersionName] = useState("");
  const [compareA, setCompareA] = useState("current");
  const [compareB, setCompareB] = useState("");
  const [compareOut, setCompareOut] = useState<string[] | null>(null);

  async function loadAll() {
    const draft = await loadData<TimetableDraft>("timetable:draft");
    if (!draft) {
      setMissingDraft(true);
      return;
    }
    setWork(await loadWorkspace());
    setMeta({
      generatedAt: draft.generatedAt,
      planWarnings: draft.planWarnings,
      dataStamp: draft.dataStamp,
    });
    setSections(draft.sections);
    setPlacements(draft.placements);
    setUnplaced(draft.unplaced.map((u) => ({ sectionId: u.sectionId, session: u.session })));
    setLocks(new Set(draft.locks ?? []));
    setTeachers((await loadData<AssignmentsDoc>("timetable:assignments"))?.teachers ?? {});
    setVersions((await loadData<TimetableVersion[]>("timetable:versions")) ?? []);
    setDirty(false);
    setHistory([]);
    setSelected(null);
    setNotice(null);
  }

  useEffect(() => {
    // initial load from the server on mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, []);

  useUnsavedGuard(dirty);

  /* ---------- derived ---------- */

  const sectionById = useMemo(
    () => new Map(sections.map((s) => [s.id, s])),
    [sections]
  );

  const [input, setInput] = useState<SolveInput | null>(null);
  const [violations, setViolations] = useState<Clash[]>([]);
  const [fixing, setFixing] = useState("");

  // buildEnvironment + findClashes come from lazily-imported solver modules
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!work || sections.length === 0) return;
      const { buildEnvironment } = await import("@/lib/solver/plan");
      const { findClashes } = await import("@/lib/solver/engine");
      const inp = buildEnvironment(sections, work.data, work.grid, work.general, teachers);
      if (cancelled) return;
      setInput(inp);
      setViolations(findClashes(inp, placements));
    })();
    return () => {
      cancelled = true;
    };
  }, [work, sections, placements, teachers]);

  const entities = useMemo(
    () => entitiesOf(view, sections, placements),
    [view, sections, placements]
  );
  const shown = entities.includes(entity) ? entity : (entities[0] ?? "");

  const cells = useMemo(() => {
    const out = new Map<string, CellItem[]>();
    placements.forEach((p) => {
      const s = sectionById.get(p.sectionId);
      const chip = s && chipFor(view, shown, s, p);
      if (!chip) return;
      for (let k = 0; k < s.periodsPerSession; k++) {
        const cellKey = `${p.day}|${p.period + k}`;
        const list = out.get(cellKey) ?? [];
        list.push({ pl: p, section: s, isStart: k === 0, key: keyOf(p), ...chip });
        out.set(cellKey, list);
      }
    });
    return out;
  }, [placements, sectionById, view, shown]);

  const selectedPlacement = selected
    ? (placements.find((p) => keyOf(p) === selected) ?? null)
    : null;
  const selectedSection = selected
    ? (sectionById.get(parseKey(selected).sectionId) ?? null)
    : null;

  // for the class in hand: which rooms it could use here, and which slots of
  // the week would take it (with the reason wherever one would not)
  const [roomOptions, setRoomOptions] = useState<string[]>([]);
  const [targets, setTargets] = useState<Map<string, MoveCheck>>(new Map());
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { moveTargets, roomChoicesAt } = await import("@/lib/solver/engine");
      if (cancelled) return;
      const here = selected ? placements.find((p) => keyOf(p) === selected) : undefined;
      setRoomOptions(input && here ? roomChoicesAt(input, placements, here) : []);
      setTargets(
        input && selected && !locks.has(selected)
          ? moveTargets(input, placements, parseKey(selected))
          : new Map()
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [input, selected, placements, locks]);

  /* ---------- actions ---------- */

  function remember() {
    setHistory((h) => [...h.slice(-49), { placements, unplaced, locks, teachers, saved: !dirty }]);
    setDirty(true);
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setPlacements(last.placements);
    setUnplaced(last.unplaced);
    setLocks(last.locks);
    setTeachers(last.teachers);
    setHistory((h) => h.slice(0, -1));
    setDirty(!last.saved);
    setSelected(null);
    setNotice({ kind: "info", text: "Last change undone." });
  }

  function selectChip(item: CellItem) {
    if (selected === item.key) {
      setSelected(null);
      setNotice(null);
      return;
    }
    if (locks.has(item.key)) {
      setNotice({
        kind: "info",
        text: `“${item.section.label}” is locked. Unlock it above to move it.`,
      });
      setSelected(item.key);
      return;
    }
    setSelected(item.key);
    setNotice({
      kind: "info",
      text: "Click a green box to move it there. Point at any other box to see what is in the way.",
    });
  }

  async function cellClick(day: string, period: number) {
    if (!selected || !input) {
      setNotice({
        kind: "info",
        text: "First click a class to pick it up, then click where it should go.",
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
    // classes that must run at the same time come along
    const { moves } = check;
    const held = moves.find((m) => locks.has(keyOf(m)));
    if (held) {
      setNotice({
        kind: "err",
        text: `“${sectionById.get(held.sectionId)?.label}” must meet at the same time and is locked. Unlock it first.`,
      });
      return;
    }
    const moving = new Set(moves.map(keyOf));
    const others = moves.slice(1).map((m) => `“${sectionById.get(m.sectionId)?.label}” (room ${m.room})`);
    remember();
    setPlacements((pls) => [...pls.filter((p) => !moving.has(keyOf(p))), ...moves]);
    setUnplaced((u) => u.filter((x) => !moving.has(keyOf(x))));
    setSelected(null);
    setNotice({
      kind: "ok",
      text:
        `Moved “${section.label}” to ${day} P${period} (room ${check.room})` +
        (others.length > 0 ? `, together with ${others.join(" and ")}.` : "."),
    });
  }

  function toggleLock(key: string) {
    remember();
    setLocks((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function unplaceSelected() {
    if (!selectedPlacement || !selectedSection) return;
    remember();
    setPlacements((pls) => pls.filter((p) => p !== selectedPlacement));
    setUnplaced((u) => [
      ...u,
      { sectionId: selectedPlacement.sectionId, session: selectedPlacement.session },
    ]);
    setSelected(null);
    setNotice({
      kind: "info",
      text: `“${selectedSection.label}” is now under Unplaced classes. Click it there, then a box, to bring it back.`,
    });
  }

  function changeRoom(room: string) {
    if (!selectedPlacement) return;
    remember();
    setPlacements((pls) =>
      pls.map((p) => (p === selectedPlacement ? { ...p, room } : p))
    );
    setNotice({
      kind: "ok",
      text: `Room changed to ${room} for “${selectedSection?.label}”.`,
    });
  }

  async function suggest(clash: Clash): Promise<Idea[]> {
    if (!input) return [];
    const { describeFix, suggestFixes } = await import("@/lib/solver/suggest");
    return suggestFixes(input, placements, clash, locks).map((s) => ({ ...s, text: describeFix(s, sections, placements) }));
  }

  async function applyIdea(idea: Idea) {
    const { applyMoves, applyTeachers } = await import("@/lib/solver/suggest");
    remember();
    setPlacements(applyMoves(placements, idea));
    setTeachers(applyTeachers(teachers, idea));
    setSelected(null);
    setNotice({ kind: "ok", text: `Done. ${idea.text}.` });
  }

  async function fixEverything() {
    if (!input) return;
    setSelected(null);
    setNotice(null);
    setFixing("Working…");
    try {
      const { fixAll } = await import("@/lib/solver/suggest");
      const { findClashes } = await import("@/lib/solver/engine");
      const before = new Map(placements.map((p) => [keyOf(p), p]));
      const next = await fixAll(input, placements, locks, (left) => setFixing(`Working… ${left} left`));
      const old = (p: Placement) => before.get(keyOf(p))!;
      const retimed = next.filter((p) => p.day !== old(p).day || p.period !== old(p).period).length;
      const roomOnly =
        next.filter((p) => p.day === old(p).day && p.period === old(p).period && p.room !== old(p).room).length;
      const left = findClashes(input, next).length;
      if (retimed + roomOnly > 0) {
        remember();
        setPlacements(next);
      }
      setNotice({
        kind: left > 0 ? "info" : "ok",
        text:
          `${violations.length - left} of ${violations.length} clashes cleared: ` +
          `${retimed} class${retimed === 1 ? "" : "es"} moved to another time, ${roomOnly} only changed room.` +
          (left > 0 ? ` ${left} need a decision from you.` : "") +
          " Press Save timetable to keep this, or Undo to go back.",
      });
    } finally {
      setFixing("");
    }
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
        dataStamp: meta.dataStamp,
      };
      const doc = await saveData("timetable:assignments", { teachers } satisfies AssignmentsDoc);
      const r = doc.ok ? await saveData("timetable:draft", draft) : doc;
      if (r.ok) {
        setDirty(false);
        setHistory((h) => h.map((b) => ({ ...b, saved: false }))); // undoing past here is a change again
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
    if (dirty && !window.confirm(`Loading “${v.name}” replaces your unsaved changes. Continue?`)) return;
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
    setHistory([]); // the steps before this belong to a different set of classes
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

  if (missingDraft)
    return (
      <Page title="Adjust by hand">
        <NoticeBox tone="warning">
          There is no timetable yet.{" "}
          <Link href="/generate" className="font-medium underline">
            Generate one
          </Link>{" "}
          first.
        </NoticeBox>
      </Page>
    );
  if (!work || !meta)
    return (
      <Page title="Adjust by hand">
        <p className="mt-4 text-slate-500">Loading the timetable…</p>
      </Page>
    );

  const stale = meta.dataStamp !== undefined && meta.dataStamp !== work.stamp;

  return (
    <Page
      title="Adjust by hand"
      intro="Click a class to pick it up. The boxes that can take it turn green; click one to move it."
    >
      <ActionBar>
        {dirty ? (
          <button onClick={() => void saveDraft()} disabled={saving} className={btnPrimary}>
            {saving ? "Saving…" : "Save timetable"}
          </button>
        ) : (
          <SavedNote />
        )}
        {history.length > 0 && (
          <button onClick={undo} className={btnSecondary}>
            Undo
          </button>
        )}
        {dirty && (
          <button
            onClick={() => {
              if (window.confirm("Discard every change since the last save?")) void loadAll();
            }}
            className={btnSecondary}
          >
            Discard changes
          </button>
        )}
        <span className="ml-auto flex flex-wrap gap-x-4 text-sm font-medium">
          <span className={violations.length > 0 ? "text-red-700" : "text-emerald-700"}>
            {violations.length > 0
              ? `✕ ${violations.length} clash${violations.length > 1 ? "es" : ""}`
              : "✓ No clashes"}
          </span>
          {unplaced.length > 0 && <span className="text-amber-700">{unplaced.length} not placed yet</span>}
        </span>

        {/* the class in hand */}
        {selected && selectedSection && (
          <div className="w-full rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-2 font-semibold text-slate-900">
                {selectedSection.label}
                <span className="font-normal text-slate-600">
                  {selectedPlacement
                    ? ` · ${selectedPlacement.day} P${selectedPlacement.period}`
                    : " · not placed yet"}
                  {teachers[selected] && ` · ${teachers[selected]}`}
                  {selectedSection.periodsPerSession > 1 && ` · ${selectedSection.periodsPerSession} periods long`}
                </span>
              </span>
              {selectedPlacement && roomOptions.length > 0 && (
                <label className="flex items-center gap-2">
                  Room
                  <select
                    value={selectedPlacement.room}
                    onChange={(e) => changeRoom(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {[...new Set([selectedPlacement.room, ...roomOptions])].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
              )}
              {selectedPlacement && (
                <>
                  <button onClick={() => toggleLock(selected)} className={btnSecondary}>
                    {locks.has(selected) ? "🔓 Unlock" : "🔒 Lock in place"}
                  </button>
                  <button onClick={unplaceSelected} disabled={locks.has(selected)} className={btnSecondary}>
                    Take off the grid
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setSelected(null);
                  setNotice(null);
                }}
                className={btnSecondary}
              >
                Put down
              </button>
            </div>
            <details className="mt-2 text-slate-600">
              <summary className="cursor-pointer">
                {selectedSection.department} · {selectedSection.size ?? "?"} students from{" "}
                {selectedSection.claims.length} group{selectedSection.claims.length > 1 ? "s" : ""}
              </summary>
              {selectedSection.claims
                .map(
                  (c) =>
                    `Sem ${c.semester} ${c.major} (${c.component}: ${c.option}${c.part ? `, part ${c.part}` : ""})`
                )
                .join("; ")}
            </details>
          </div>
        )}
        {notice && (
          <p
            role="status"
            className={`w-full text-sm ${
              notice.kind === "ok" ? "text-emerald-700" : notice.kind === "err" ? "text-red-700" : "text-sky-800"
            }`}
          >
            {notice.text}
          </p>
        )}
      </ActionBar>

      {violations.length > 0 && (
        <NoticeBox tone="error">
          <ClashList
            clashes={violations}
            note={stale ? "This usually means the data changed after the timetable was made." : undefined}
            busy={fixing}
            onSuggest={suggest}
            onApply={(idea) => void applyIdea(idea)}
            onFixAll={() => void fixEverything()}
          />
        </NoticeBox>
      )}
      {stale && (
        <NoticeBox tone="warning">
          Your data or settings changed after this timetable was made, so new papers or groups are not on it.{" "}
          <Link href="/generate" className="font-medium underline">
            Generate again
          </Link>{" "}
          to include them. Lock the classes you want to keep in place.
        </NoticeBox>
      )}

      {unplaced.length > 0 && (
        <NoticeBox tone="warning">
          <p className="font-semibold">Unplaced classes ({unplaced.length}). Click one, then click a green box.</p>
          <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {unplaced.map((u) => {
              const s = sectionById.get(u.sectionId);
              const k = keyOf(u);
              return (
                <button
                  key={k}
                  onClick={() => {
                    setSelected(k);
                    setNotice({ kind: "info", text: "Click a green box to place it." });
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
        </NoticeBox>
      )}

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
            onCellClick={(d, p) => void cellClick(d, p)}
            cellClass={(d, p) => {
              const t = targets.get(`${d}|${p}`);
              const here = selectedPlacement?.day === d && selectedPlacement.period === p;
              return !t || here ? "" : t.ok ? "bg-emerald-100 hover:bg-emerald-200" : "bg-slate-50 opacity-60";
            }}
            cellTitle={(d, p) => {
              const t = targets.get(`${d}|${p}`);
              const here = selectedPlacement?.day === d && selectedPlacement.period === p;
              return !t || here ? undefined : t.ok ? `Move here (room ${t.room})` : `Not possible: ${t.reason}`;
            }}
            renderItem={(item) =>
              item.isStart ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    selectChip(item);
                  }}
                  aria-pressed={selected === item.key}
                  className={`mb-1 block w-full rounded px-1.5 py-1 text-left ${
                    selected === item.key
                      ? "bg-indigo-600 text-white ring-2 ring-indigo-300"
                      : locks.has(item.key)
                        ? "bg-slate-200 text-slate-700"
                        : "bg-indigo-50 text-indigo-950 hover:bg-indigo-100"
                  }`}
                >
                  <span className="block font-medium">
                    {locks.has(item.key) && "🔒 "}
                    {item.title}
                  </span>
                  <span className="block opacity-70">{item.detail}</span>
                </button>
              ) : (
                <span className="mb-1 block rounded bg-indigo-50/60 px-1.5 py-1 italic text-indigo-500">
                  ↳ {item.title} (contd.)
                </span>
              )
            }
          />
        </div>
      </section>

      <Fold title="Saved versions" summary={versions.length ? `${versions.length} saved` : "keep, reload or compare snapshots"}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Version name"
            value={versionName}
            onChange={(e) => setVersionName(e.target.value)}
            placeholder="Name, e.g. Before the Geography swap"
            className="w-72 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button onClick={() => void saveVersion()} className={btnPrimary}>
            Save this version
          </button>
        </div>

        {versions.length > 0 && (
          <>
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="font-medium text-slate-800">{v.name}</span>
                  <span className="text-slate-500">
                    {new Date(v.savedAt).toLocaleString()} · {v.placements.length} classes
                  </span>
                  <span className="grow" />
                  <button onClick={() => loadVersion(v)} className={btnSecondary}>
                    Load onto board
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm(`Delete the version “${v.name}”? This cannot be undone.`))
                        void persistVersions(versions.filter((x) => x.id !== v.id));
                    }}
                    className={btnDanger}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-sm">
              <span className="font-medium text-slate-700">Compare</span>
              <select
                aria-label="First version"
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
                aria-label="Second version"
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
              <button onClick={runCompare} disabled={!compareB || compareA === compareB} className={btnSecondary}>
                Compare
              </button>
            </div>
            {compareOut !== null && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                {compareOut.length === 0 ? (
                  <p>No differences: the two are identical.</p>
                ) : (
                  <>
                    <p className="font-medium">
                      {compareOut.length} difference{compareOut.length > 1 ? "s" : ""}:
                    </p>
                    <FoldedList items={compareOut} show={15} />
                  </>
                )}
              </div>
            )}
          </>
        )}
      </Fold>
    </Page>
  );
}
