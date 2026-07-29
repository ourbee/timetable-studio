/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The solver engine. Pure TypeScript, no dependencies, deterministic for a
// given seed — runs in a Web Worker (or inline as a fallback).
//
// Strategy (FET-style heuristic over a Hard/Soft model):
//   1. GREEDY: place the most constrained sections first, choosing the
//      feasible slot that best spreads sessions and balances departments.
//   2. REPAIR: for anything unplaced, try single-ejection — move one blocking
//      placement elsewhere to open the slot.
//   3. POLISH: hill-climb random re-placements that reduce the soft score
//      (student gaps, same-day repeats, department imbalance).
// Multiple restarts with different seeds; the best result wins.

import { buildClashSets } from "./plan";
import { Placement, Section, SolveInput, SolveResult, Unplaced } from "./types";

/* ---------- deterministic RNG ---------- */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- solver state ---------- */

type Slot = { day: string; period: number };

class State {
  readonly input: SolveInput;
  readonly clash: Map<string, Set<string>>;
  readonly sectionById = new Map<string, Section>();
  readonly slots: Slot[] = [];
  readonly periodsByDay = new Map<string, number[]>();
  // occupancy
  roomBusy = new Map<string, string>(); // "day|period|room" → sectionId
  slotSections = new Map<string, string[]>(); // "day|period" → sectionIds
  deptCount = new Map<string, number>(); // "dept|day|period" → count
  dayCount = new Map<string, number>(); // "sectionId|day" → sessions that day
  placements: Placement[] = [];

  constructor(input: SolveInput, clash: Map<string, Set<string>>) {
    this.input = input;
    this.clash = clash;
    input.sections.forEach((s) => this.sectionById.set(s.id, s));
    input.days.forEach((d) => {
      this.periodsByDay.set(d.day, d.periods);
      d.periods.forEach((p) => this.slots.push({ day: d.day, period: p }));
    });
  }

  spanPeriods(section: Section, slot: Slot): number[] | null {
    const periods = this.periodsByDay.get(slot.day)!;
    const span: number[] = [];
    for (let k = 0; k < section.periodsPerSession; k++) {
      const p = slot.period + k;
      if (!periods.includes(p)) return null; // runs off the day / into a break
      span.push(p);
    }
    return span;
  }

  /** Returns a free suitable room for the whole span, or a failure reason. */
  tryFit(section: Section, slot: Slot): { room: string } | { reason: string } {
    const span = this.spanPeriods(section, slot);
    if (!span) return { reason: "session does not fit inside the day" };

    if (this.input.onePaperSessionPerDay && (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) > 0)
      return { reason: "this class already meets that day" };

    for (const p of span) {
      const here = this.slotSections.get(`${slot.day}|${p}`) ?? [];
      // the same students attend every session of a section, so two sessions
      // of one section must never overlap — even when the one-session-per-day
      // rule is relaxed (this also keeps remove()'s bookkeeping exact)
      if (here.includes(section.id))
        return { reason: "another session of this class is already at that time" };
      for (const other of here) {
        if (this.clash.get(section.id)?.has(other))
          return { reason: "students are already in another class of their bundle" };
      }
      const dept = section.department.toLowerCase();
      const avail = this.input.deptAvailability[dept]?.[slot.day] ?? Number.MAX_SAFE_INTEGER;
      if ((this.deptCount.get(`${dept}|${slot.day}|${p}`) ?? 0) >= avail)
        return { reason: "the department has no free teacher in that slot" };
    }

    // a single room must be free across the whole span
    const need = section.size ?? 0;
    const candidates = this.input.rooms
      .filter((r) => (section.roomType ? r.type.toLowerCase() === section.roomType.toLowerCase() : true))
      .filter((r) => r.capacity >= need)
      .sort((a, b) => {
        // untyped classes prefer ordinary lecture rooms, keeping labs and
        // seminar halls free for the classes that truly need them
        if (!section.roomType) {
          const pa = a.type.toLowerCase() === "lecture" || a.type === "" ? 0 : 1;
          const pb = b.type.toLowerCase() === "lecture" || b.type === "" ? 0 : 1;
          if (pa !== pb) return pa - pb;
        }
        return a.capacity - b.capacity; // then best fit: smallest adequate
      });
    for (const r of candidates) {
      if (span.every((p) => !this.roomBusy.has(`${slot.day}|${p}|${r.room}`))) return { room: r.room };
    }
    return { reason: "no suitable room is free" };
  }

  place(section: Section, session: number, slot: Slot, room: string) {
    const span = this.spanPeriods(section, slot)!;
    span.forEach((p) => {
      this.roomBusy.set(`${slot.day}|${p}|${room}`, section.id);
      const list = this.slotSections.get(`${slot.day}|${p}`) ?? [];
      list.push(section.id);
      this.slotSections.set(`${slot.day}|${p}`, list);
      const dk = `${section.department.toLowerCase()}|${slot.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 0) + 1);
    });
    this.dayCount.set(`${section.id}|${slot.day}`, (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) + 1);
    this.placements.push({ sectionId: section.id, session, day: slot.day, period: slot.period, room });
  }

  remove(pl: Placement) {
    const section = this.sectionById.get(pl.sectionId)!;
    const span = this.spanPeriods(section, { day: pl.day, period: pl.period })!;
    span.forEach((p) => {
      this.roomBusy.delete(`${pl.day}|${p}|${pl.room}`);
      const key = `${pl.day}|${p}`;
      // remove exactly ONE occurrence — a blanket filter would silently drop
      // other entries of the same section and corrupt the occupancy books
      const list = this.slotSections.get(key) ?? [];
      const idx = list.indexOf(pl.sectionId);
      if (idx >= 0) list.splice(idx, 1);
      this.slotSections.set(key, list);
      const dk = `${section.department.toLowerCase()}|${pl.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 1) - 1);
    });
    const dc = `${pl.sectionId}|${pl.day}`;
    this.dayCount.set(dc, (this.dayCount.get(dc) ?? 1) - 1);
    this.placements = this.placements.filter((p) => p !== pl);
  }
}

/* ---------- soft score (lower = better) ---------- */

export function softScore(input: SolveInput, placements: Placement[]): number {
  const bySection = new Map<string, Placement[]>();
  placements.forEach((p) => {
    const l = bySection.get(p.sectionId) ?? [];
    l.push(p);
    bySection.set(p.sectionId, l);
  });

  let score = 0;

  // same-day repeats (only penalised when the hard toggle is off)
  bySection.forEach((pls) => {
    const perDay = new Map<string, number>();
    pls.forEach((p) => perDay.set(p.day, (perDay.get(p.day) ?? 0) + 1));
    perDay.forEach((n) => {
      if (n > 1) score += (n - 1) * 3;
    });
  });

  // student gaps: for each cohort, idle periods between first and last class
  const cohortSlots = new Map<string, Map<string, number[]>>(); // cohort → day → periods
  input.sections.forEach((s) => {
    const pls = bySection.get(s.id) ?? [];
    s.claims.forEach((c) => {
      const cohort = `${c.semester}|${c.major.toLowerCase()}`;
      const days = cohortSlots.get(cohort) ?? new Map<string, number[]>();
      pls.forEach((p) => {
        const list = days.get(p.day) ?? [];
        for (let k = 0; k < s.periodsPerSession; k++) list.push(p.period + k);
        days.set(p.day, list);
      });
      cohortSlots.set(cohort, days);
    });
  });
  cohortSlots.forEach((days) => {
    days.forEach((periods) => {
      const uniq = [...new Set(periods)].sort((a, b) => a - b);
      if (uniq.length > 1) score += (uniq[uniq.length - 1] - uniq[0] + 1 - uniq.length) * 2;
    });
  });

  // department imbalance across days
  const deptDay = new Map<string, Map<string, number>>();
  placements.forEach((p) => {
    const s = input.sections.find((x) => x.id === p.sectionId)!;
    const days = deptDay.get(s.department) ?? new Map<string, number>();
    days.set(p.day, (days.get(p.day) ?? 0) + 1);
    deptDay.set(s.department, days);
  });
  deptDay.forEach((days) => {
    const counts = input.days.map((d) => days.get(d.day) ?? 0);
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
    score += counts.reduce((s2, c) => s2 + Math.abs(c - mean), 0);
  });

  return Math.round(score);
}

/* ---------- verification (reused by the editor for live checks) ---------- */

export function verify(input: SolveInput, placements: Placement[]): string[] {
  const violations: string[] = [];
  const clash = buildClashSets(input.sections);
  const state = new State(input, clash);
  placements.forEach((pl) => {
    const section = state.sectionById.get(pl.sectionId);
    if (!section) {
      violations.push(`Unknown section "${pl.sectionId}".`);
      return;
    }
    const fit = state.tryFit(section, { day: pl.day, period: pl.period });
    if ("reason" in fit) {
      violations.push(`${section.label} @ ${pl.day} P${pl.period}: ${fit.reason}.`);
      return;
    }
    // tryFit proves SOME room works; now hold the placement to ITS room
    const span = state.spanPeriods(section, { day: pl.day, period: pl.period })!;
    const at = `${pl.day} P${pl.period}`;
    const roomRow = input.rooms.find((r) => r.room === pl.room);
    if (!roomRow) {
      violations.push(`${section.label} @ ${at}: room “${pl.room}” no longer exists.`);
    } else if (
      section.roomType &&
      roomRow.type.toLowerCase() !== section.roomType.toLowerCase()
    ) {
      violations.push(
        `${section.label} @ ${at}: needs a ${section.roomType} but is in “${pl.room}” (${roomRow.type}).`
      );
    } else if ((section.size ?? 0) > roomRow.capacity) {
      violations.push(
        `${section.label} @ ${at}: ${section.size} students in “${pl.room}” which seats ${roomRow.capacity}.`
      );
    } else {
      const busyAt = span.find((p) => state.roomBusy.has(`${pl.day}|${p}|${pl.room}`));
      if (busyAt !== undefined) {
        const otherId = state.roomBusy.get(`${pl.day}|${busyAt}|${pl.room}`)!;
        const other = state.sectionById.get(otherId);
        violations.push(
          `${section.label} @ ${at}: room “${pl.room}” is already taken by ${other?.label ?? otherId}.`
        );
      }
    }
    state.place(section, pl.session, { day: pl.day, period: pl.period }, pl.room);
  });
  return violations;
}

/* ---------- editor helpers (Stage 6) ---------- */

// Fill a state with existing placements, skipping the session being moved
// (and silently skipping anything that no longer fits the grid at all).
function occupy(
  state: State,
  placements: Placement[],
  skip?: { sectionId: string; session: number }
) {
  for (const pl of placements) {
    if (skip && pl.sectionId === skip.sectionId && pl.session === skip.session) continue;
    const s = state.sectionById.get(pl.sectionId);
    if (!s) continue;
    if (!state.spanPeriods(s, { day: pl.day, period: pl.period })) continue;
    state.place(s, pl.session, { day: pl.day, period: pl.period }, pl.room);
  }
}

export type MoveCheck = { ok: true; room: string } | { ok: false; reason: string };

/**
 * Can this session live at (day, period), given every other placement?
 * On success returns the room it would use; on failure, a plain-language
 * explanation naming the classes or limits in the way.
 */
export function tryMove(
  input: SolveInput,
  placements: Placement[],
  moving: { sectionId: string; session: number },
  target: Slot
): MoveCheck {
  const clash = buildClashSets(input.sections);
  const state = new State(input, clash);
  occupy(state, placements, moving);

  const section = state.sectionById.get(moving.sectionId);
  if (!section) return { ok: false, reason: "this class no longer exists in the current plan" };

  const fit = state.tryFit(section, target);
  if ("room" in fit) return { ok: true, room: fit.room };

  // turn the solver's terse reason into a specific, named explanation
  const span = state.spanPeriods(section, target);
  const at = `${target.day} P${target.period}`;

  if (!span) {
    return {
      ok: false,
      reason:
        section.periodsPerSession > 1
          ? `a ${section.periodsPerSession}-period class starting at ${at} would run past the end of the day or into a break`
          : `${at} is not a teaching period on ${target.day}`,
    };
  }

  if (fit.reason === "another session of this class is already at that time") {
    return {
      ok: false,
      reason: `another weekly class of “${section.label}” is already at ${at} — the same students attend both`,
    };
  }

  if (fit.reason === "this class already meets that day") {
    return {
      ok: false,
      reason: `this class already meets on ${target.day}, and the one-session-per-day rule is switched on (Settings)`,
    };
  }

  if (fit.reason === "students are already in another class of their bundle") {
    const blockers = new Set<string>();
    for (const p of span) {
      for (const otherId of state.slotSections.get(`${target.day}|${p}`) ?? []) {
        if (clash.get(section.id)?.has(otherId)) {
          blockers.add(state.sectionById.get(otherId)?.label ?? otherId);
        }
      }
    }
    return {
      ok: false,
      reason: `the same students are already in “${[...blockers].join("”, “")}” at ${at}`,
    };
  }

  if (fit.reason === "the department has no free teacher in that slot") {
    const dept = section.department.toLowerCase();
    const avail = input.deptAvailability[dept]?.[target.day];
    return {
      ok: false,
      reason: `every ${section.department} teacher is already teaching at ${at} (only ${avail} present on ${target.day}s after off-days)`,
    };
  }

  // remaining case: no suitable room
  return {
    ok: false,
    reason: `no free ${section.roomType ? section.roomType.toLowerCase() + " " : ""}room with ${
      section.size ?? "enough"
    } seats at ${at}`,
  };
}

/** Rooms this placed session could switch to, right where it is. */
export function roomChoicesAt(
  input: SolveInput,
  placements: Placement[],
  moving: Placement
): string[] {
  const clash = buildClashSets(input.sections);
  const state = new State(input, clash);
  occupy(state, placements, moving);
  const section = state.sectionById.get(moving.sectionId);
  if (!section) return [];
  const span = state.spanPeriods(section, { day: moving.day, period: moving.period });
  if (!span) return [];
  const need = section.size ?? 0;
  return input.rooms
    .filter((r) =>
      section.roomType ? r.type.toLowerCase() === section.roomType.toLowerCase() : true
    )
    .filter((r) => r.capacity >= need)
    .filter((r) => span.every((p) => !state.roomBusy.has(`${moving.day}|${p}|${r.room}`)))
    .map((r) => r.room)
    .sort();
}

/* ---------- the solve loop ---------- */

export function solve(input: SolveInput, opts?: { restarts?: number; seed?: number }): SolveResult {
  const started = Date.now();
  const restarts = opts?.restarts ?? 4;
  const clash = buildClashSets(input.sections);

  let best: { placements: Placement[]; unplaced: Unplaced[]; soft: number } | null = null;

  for (let attempt = 0; attempt < restarts; attempt++) {
    const rnd = mulberry32((opts?.seed ?? 12345) + attempt * 7919);
    const state = new State(input, clash);

    // difficulty order: most clash-entangled and department-tight first
    const order = [...input.sections].sort((a, b) => {
      const da = (clash.get(a.id)?.size ?? 0) * a.sessionsPerWeek + (a.size ?? 0) / 40;
      const db = (clash.get(b.id)?.size ?? 0) * b.sessionsPerWeek + (b.size ?? 0) / 40;
      return db - da + (rnd() - 0.5);
    });

    const unplaced: Unplaced[] = [];

    for (const section of order) {
      for (let session = 0; session < section.sessionsPerWeek; session++) {
        const reasons: Record<string, number> = {};
        let chosen: { slot: Slot; room: string; score: number } | null = null;
        for (const slot of state.slots) {
          const fit = state.tryFit(section, slot);
          if ("reason" in fit) {
            reasons[fit.reason] = (reasons[fit.reason] ?? 0) + 1;
            continue;
          }
          // prefer new days (spread), lighter dept days, mild randomness
          const already = state.dayCount.get(`${section.id}|${slot.day}`) ?? 0;
          const deptLoad = state.deptCount.get(
            `${section.department.toLowerCase()}|${slot.day}|${slot.period}`
          ) ?? 0;
          const score = (already === 0 ? 10 : 0) - deptLoad + rnd() * 2;
          if (!chosen || score > chosen.score) chosen = { slot, room: fit.room, score };
        }
        if (chosen) state.place(section, session, chosen.slot, chosen.room);
        else unplaced.push({ sectionId: section.id, session, reasons });
      }
    }

    // repair: "ruin & recreate" — repeatedly tear a few random placements
    // out and re-place everything missing in a fresh random order, keeping
    // the best arrangement seen. Simple, and very effective on tight grids.
    const placeOne = (section: Section, session: number): boolean => {
      let picked: { slot: Slot; room: string; score: number } | null = null;
      for (const slot of state.slots) {
        const fit = state.tryFit(section, slot);
        if ("reason" in fit) continue;
        const already = state.dayCount.get(`${section.id}|${slot.day}`) ?? 0;
        const score = (already === 0 ? 10 : 0) + rnd() * 4;
        if (!picked || score > picked.score) picked = { slot, room: fit.room, score };
      }
      if (picked) state.place(section, session, picked.slot, picked.room);
      return picked !== null;
    };

    let missing: { sectionId: string; session: number }[] = unplaced.map((u) => ({
      sectionId: u.sectionId,
      session: u.session,
    }));
    let bestSnapshot = [...state.placements];
    let bestMissing = missing.length;

    for (let round = 0; round < 120 && bestMissing > 0; round++) {
      // ruin: remove a handful of random placements
      const removeCount = Math.min(6, state.placements.length);
      for (let k = 0; k < removeCount; k++) {
        const pl = state.placements[Math.floor(rnd() * state.placements.length)];
        missing.push({ sectionId: pl.sectionId, session: pl.session });
        state.remove(pl);
      }
      // recreate: try to place everything missing, hardest-random order
      missing.sort(() => rnd() - 0.5);
      const still: typeof missing = [];
      for (const m of missing) {
        if (!placeOne(state.sectionById.get(m.sectionId)!, m.session)) still.push(m);
      }
      missing = still;
      if (missing.length < bestMissing) {
        bestMissing = missing.length;
        bestSnapshot = [...state.placements];
      }
    }

    // restore the best arrangement found
    if (state.placements.length !== bestSnapshot.length || bestMissing < missing.length) {
      [...state.placements].forEach((pl) => state.remove(pl));
      bestSnapshot.forEach((pl) =>
        state.place(state.sectionById.get(pl.sectionId)!, pl.session, { day: pl.day, period: pl.period }, pl.room)
      );
    }
    // recompute what is still missing, with fresh reasons for the report
    unplaced.length = 0;
    const placedCount = new Map<string, number>();
    state.placements.forEach((p) =>
      placedCount.set(p.sectionId, (placedCount.get(p.sectionId) ?? 0) + 1)
    );
    for (const section of input.sections) {
      const have = placedCount.get(section.id) ?? 0;
      for (let s = have; s < section.sessionsPerWeek; s++) {
        const reasons: Record<string, number> = {};
        for (const slot of state.slots) {
          const fit = state.tryFit(section, slot);
          if ("reason" in fit) reasons[fit.reason] = (reasons[fit.reason] ?? 0) + 1;
        }
        unplaced.push({ sectionId: section.id, session: s, reasons });
      }
    }

    // polish soft score with random re-placement hill-climbing
    let currentSoft = softScore(input, state.placements);
    const iterations = 1200;
    for (let i = 0; i < iterations; i++) {
      const pl = state.placements[Math.floor(rnd() * state.placements.length)];
      if (!pl) break;
      const section = state.sectionById.get(pl.sectionId)!;
      const alt = state.slots[Math.floor(rnd() * state.slots.length)];
      if (alt.day === pl.day && alt.period === pl.period) continue;
      const saved = { ...pl };
      state.remove(pl);
      const fit = state.tryFit(section, alt);
      if ("reason" in fit) {
        state.place(section, saved.session, { day: saved.day, period: saved.period }, saved.room);
        continue;
      }
      state.place(section, saved.session, alt, fit.room);
      const trial = softScore(input, state.placements);
      if (trial <= currentSoft) {
        currentSoft = trial;
      } else {
        const undo = state.placements[state.placements.length - 1];
        state.remove(undo);
        state.place(section, saved.session, { day: saved.day, period: saved.period }, saved.room);
      }
    }

    if (
      !best ||
      unplaced.length < best.unplaced.length ||
      (unplaced.length === best.unplaced.length && currentSoft < best.soft)
    ) {
      best = { placements: [...state.placements], unplaced: [...unplaced], soft: currentSoft };
    }
    if (best.unplaced.length === 0 && attempt >= 1) break; // good enough, stop early
  }

  return {
    placements: best!.placements,
    unplaced: best!.unplaced,
    softScore: best!.soft,
    restartsUsed: restarts,
    elapsedMs: Date.now() - started,
  };
}
