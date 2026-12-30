/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The solver engine. Pure TypeScript, no dependencies, deterministic for a
// given seed.
//
// Strategy (FET-style heuristic over a Hard/Soft model):
//   1. GREEDY: place the most constrained sections first, choosing the
//      feasible slot that best spreads sessions and balances departments.
//   2. REPAIR: push each unplaced session into the slot that displaces the
//      least, then find those displaced sessions a new home in turn. Sessions
//      that keep being displaced become harder to displace, so the search
//      cannot run in circles.
//   3. POLISH: hill-climb random re-placements that reduce the soft score
//      (student gaps, same-day repeats, department imbalance).
// Several restarts with different seeds; the best result wins. Sessions the
// user has locked are placed first and never touched.

import { normName } from "@/lib/model/types";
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

const keyOf = (p: { sectionId: string; session: number }) => `${p.sectionId}#${p.session}`;

class State {
  readonly input: SolveInput;
  readonly clash: Map<string, Set<string>>;
  readonly sectionById = new Map<string, Section>();
  readonly slots: Slot[] = [];
  readonly periodsByDay = new Map<string, number[]>();
  private readonly deptKey = new Map<string, string>(); // section → normalised department
  private readonly rooms = new Map<string, string[]>(); // section → usable rooms, best first
  // occupancy
  roomBusy = new Map<string, Placement>(); // "day|period|room"
  slotPlacements = new Map<string, Placement[]>(); // "day|period"
  deptCount = new Map<string, number>(); // "dept|day|period" → count
  dayCount = new Map<string, number>(); // "sectionId|day" → sessions that day
  placements: Placement[] = [];

  constructor(input: SolveInput, clash: Map<string, Set<string>>) {
    this.input = input;
    this.clash = clash;
    input.sections.forEach((s) => {
      this.sectionById.set(s.id, s);
      this.deptKey.set(s.id, normName(s.department));
    });
    input.days.forEach((d) => {
      this.periodsByDay.set(d.day, d.periods);
      d.periods.forEach((p) => this.slots.push({ day: d.day, period: p }));
    });
  }

  dept(section: Section): string {
    return this.deptKey.get(section.id)!;
  }

  /** Department teachers present on a day (off-days already taken out). */
  available(section: Section, day: string): number {
    return this.input.deptAvailability[this.dept(section)]?.[day] ?? Number.MAX_SAFE_INTEGER;
  }

  /** Rooms of the right type and size, most suitable first. */
  roomsFor(section: Section): string[] {
    const known = this.rooms.get(section.id);
    if (known) return known;
    const need = section.size ?? 0;
    const ordinary = (type: string) => (type === "" || normName(type) === "lecture" ? 0 : 1);
    const list = this.input.rooms
      .filter((r) => !section.roomType || normName(r.type) === normName(section.roomType))
      .filter((r) => r.capacity >= need)
      .sort(
        (a, b) =>
          // untyped classes prefer ordinary lecture rooms, keeping labs and
          // seminar halls free for the classes that truly need them
          (section.roomType ? 0 : ordinary(a.type) - ordinary(b.type)) ||
          a.capacity - b.capacity // then best fit: smallest adequate
      )
      .map((r) => r.room);
    this.rooms.set(section.id, list);
    return list;
  }

  spanPeriods(section: Section, slot: Slot): number[] | null {
    const periods = this.periodsByDay.get(slot.day);
    if (!periods) return null; // the day has since been switched off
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

    const clashes = this.clash.get(section.id);
    const dept = this.dept(section);
    const avail = this.available(section, slot.day);
    for (const p of span) {
      for (const other of this.slotPlacements.get(`${slot.day}|${p}`) ?? []) {
        // the same students attend every session of a section, so two sessions
        // of one section must never overlap — even when the one-session-per-day
        // rule is relaxed
        if (other.sectionId === section.id)
          return { reason: "another session of this class is already at that time" };
        if (clashes?.has(other.sectionId))
          return { reason: "students are already in another class of their bundle" };
      }
      if ((this.deptCount.get(`${dept}|${slot.day}|${p}`) ?? 0) >= avail)
        return { reason: "the department has no free teacher in that slot" };
    }

    // a single room must be free across the whole span
    for (const room of this.roomsFor(section)) {
      if (span.every((p) => !this.roomBusy.has(`${slot.day}|${p}|${room}`))) return { room };
    }
    return { reason: "no suitable room is free" };
  }

  /**
   * What would have to move for this session to take the slot? Null when
   * nothing could make it fit (off the grid, no teacher at all that day, no
   * room big enough) or when a locked session is in the way.
   */
  blockers(
    section: Section,
    slot: Slot,
    locked: Set<string>,
    cost: (p: Placement) => number
  ): { room: string; eject: Placement[] } | null {
    const span = this.spanPeriods(section, slot);
    if (!span) return null;
    const avail = this.available(section, slot.day);
    if (avail < 1) return null;
    const eject = new Set<Placement>();
    const clashes = this.clash.get(section.id);
    const dept = this.dept(section);

    if (this.input.onePaperSessionPerDay && (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) > 0)
      this.placements.forEach((p) => {
        if (p.sectionId === section.id && p.day === slot.day) eject.add(p);
      });

    for (const p of span) {
      const here = this.slotPlacements.get(`${slot.day}|${p}`) ?? [];
      const sameDept: Placement[] = [];
      for (const other of here) {
        if (other.sectionId === section.id || clashes?.has(other.sectionId)) eject.add(other);
        else if (!eject.has(other) && this.dept(this.sectionById.get(other.sectionId)!) === dept)
          sameDept.push(other);
      }
      const surplus = sameDept.length - avail + 1;
      if (surplus > 0)
        sameDept
          .sort((a, b) => cost(a) - cost(b))
          .slice(0, surplus)
          .forEach((o) => eject.add(o));
    }
    for (const p of eject) if (locked.has(keyOf(p))) return null;

    let best: { room: string; extra: Placement[]; cost: number } | null = null;
    for (const room of this.roomsFor(section)) {
      const extra = new Set<Placement>();
      for (const p of span) {
        const user = this.roomBusy.get(`${slot.day}|${p}|${room}`);
        if (user && !eject.has(user)) extra.add(user);
      }
      if (extra.size === 0) return { room, eject: [...eject] };
      if ([...extra].some((p) => locked.has(keyOf(p)))) continue;
      const c = [...extra].reduce((s, p) => s + cost(p), 0);
      if (!best || c < best.cost) best = { room, extra: [...extra], cost: c };
    }
    return best && { room: best.room, eject: [...eject, ...best.extra] };
  }

  place(section: Section, session: number, slot: Slot, room: string) {
    const pl: Placement = { sectionId: section.id, session, day: slot.day, period: slot.period, room };
    this.spanPeriods(section, slot)!.forEach((p) => {
      this.roomBusy.set(`${slot.day}|${p}|${room}`, pl);
      const key = `${slot.day}|${p}`;
      const list = this.slotPlacements.get(key);
      if (list) list.push(pl);
      else this.slotPlacements.set(key, [pl]);
      const dk = `${this.dept(section)}|${slot.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 0) + 1);
    });
    const dc = `${section.id}|${slot.day}`;
    this.dayCount.set(dc, (this.dayCount.get(dc) ?? 0) + 1);
    this.placements.push(pl);
    return pl;
  }

  remove(pl: Placement) {
    const section = this.sectionById.get(pl.sectionId)!;
    this.spanPeriods(section, { day: pl.day, period: pl.period })!.forEach((p) => {
      const rk = `${pl.day}|${p}|${pl.room}`;
      if (this.roomBusy.get(rk) === pl) this.roomBusy.delete(rk);
      const list = this.slotPlacements.get(`${pl.day}|${p}`) ?? [];
      const idx = list.indexOf(pl);
      if (idx >= 0) list.splice(idx, 1);
      const dk = `${this.dept(section)}|${pl.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 1) - 1);
    });
    const dc = `${pl.sectionId}|${pl.day}`;
    this.dayCount.set(dc, (this.dayCount.get(dc) ?? 1) - 1);
    this.placements.splice(this.placements.indexOf(pl), 1);
  }

  /** Replace everything with an earlier arrangement. */
  restore(snapshot: Placement[]) {
    [...this.placements].forEach((pl) => this.remove(pl));
    snapshot.forEach((pl) => this.place(this.sectionById.get(pl.sectionId)!, pl.session, pl, pl.room));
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
  const sectionById = new Map(input.sections.map((s) => [s.id, s]));
  placements.forEach((p) => {
    const s = sectionById.get(p.sectionId)!;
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
  const seen = new Set<string>();
  placements.forEach((pl) => {
    const section = state.sectionById.get(pl.sectionId);
    if (!section) {
      violations.push(`Unknown section "${pl.sectionId}".`);
      return;
    }
    if (seen.has(keyOf(pl))) {
      violations.push(`${section.label}: weekly class ${pl.session + 1} appears twice.`);
      return;
    }
    seen.add(keyOf(pl));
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
      normName(roomRow.type) !== normName(section.roomType)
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
        const otherId = state.roomBusy.get(`${pl.day}|${busyAt}|${pl.room}`)!.sectionId;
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
  const state = new State(input, buildClashSets(input.sections));
  occupy(state, placements, moving);
  const section = state.sectionById.get(moving.sectionId);
  if (!section) return { ok: false, reason: "this class no longer exists in the current plan" };
  return checkMove(state, section, target);
}

/** tryMove for every teaching slot of the week, keyed "day|period". */
export function moveTargets(
  input: SolveInput,
  placements: Placement[],
  moving: { sectionId: string; session: number }
): Map<string, MoveCheck> {
  const state = new State(input, buildClashSets(input.sections));
  occupy(state, placements, moving);
  const section = state.sectionById.get(moving.sectionId);
  const out = new Map<string, MoveCheck>();
  if (section)
    state.slots.forEach((slot) =>
      out.set(`${slot.day}|${slot.period}`, checkMove(state, section, slot))
    );
  return out;
}

function checkMove(state: State, section: Section, target: Slot): MoveCheck {
  const { clash } = state;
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
      for (const { sectionId: otherId } of state.slotPlacements.get(`${target.day}|${p}`) ?? []) {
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
    const avail = state.available(section, target.day);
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
  return state
    .roomsFor(section)
    .filter((room) => span.every((p) => !state.roomBusy.has(`${moving.day}|${p}|${room}`)))
    .sort();
}

/* ---------- the solve loop ---------- */

export type SolveOptions = {
  restarts?: number;
  seed?: number;
  /** Sessions to keep exactly where they are (locked in the editor). */
  fixed?: Placement[];
};

type Attempt = { placements: Placement[]; unplaced: Unplaced[]; soft: number };

const better = (a: Attempt, b: Attempt | null) =>
  !b ||
  a.unplaced.length < b.unplaced.length ||
  (a.unplaced.length === b.unplaced.length && a.soft < b.soft);

function runAttempt(input: SolveInput, seed: number, fixed: Placement[]): Attempt {
  const clash = buildClashSets(input.sections);
  const rnd = mulberry32(seed);
  const state = new State(input, clash);

  // locked sessions first; one that no longer fits the data is solved afresh
  const locked = new Set<string>();
  fixed.forEach((pl) => {
    const section = state.sectionById.get(pl.sectionId);
    if (!section || pl.session >= section.sessionsPerWeek || locked.has(keyOf(pl))) return;
    if (!("room" in state.tryFit(section, pl))) return;
    const span = state.spanPeriods(section, pl)!;
    if (!state.roomsFor(section).includes(pl.room)) return;
    if (span.some((p) => state.roomBusy.has(`${pl.day}|${p}|${pl.room}`))) return;
    state.place(section, pl.session, pl, pl.room);
    locked.add(keyOf(pl));
  });

  /* --- greedy: most clash-entangled first --- */
  const weight = (s: Section) =>
    (clash.get(s.id)?.size ?? 0) * s.sessionsPerWeek * s.periodsPerSession + (s.size ?? 0) / 40;
  const order = input.sections
    .map((s) => ({ s, w: weight(s) + rnd() }))
    .sort((a, b) => b.w - a.w)
    .map((x) => x.s);

  let missing: { sectionId: string; session: number }[] = [];
  for (const section of order) {
    for (let session = 0; session < section.sessionsPerWeek; session++) {
      if (locked.has(keyOf({ sectionId: section.id, session }))) continue;
      let chosen: { slot: Slot; room: string; score: number } | null = null;
      for (const slot of state.slots) {
        const fit = state.tryFit(section, slot);
        if ("reason" in fit) continue;
        // prefer new days (spread), lighter dept slots, mild randomness
        const already = state.dayCount.get(`${section.id}|${slot.day}`) ?? 0;
        const deptLoad = state.deptCount.get(`${state.dept(section)}|${slot.day}|${slot.period}`) ?? 0;
        const score = (already === 0 ? 10 : 0) - deptLoad + rnd() * 2;
        if (!chosen || score > chosen.score) chosen = { slot, room: fit.room, score };
      }
      if (chosen) state.place(section, session, chosen.slot, chosen.room);
      else missing.push({ sectionId: section.id, session });
    }
  }

  /* --- repair by displacement --- */
  let bestSnapshot = [...state.placements];
  let bestMissing = missing;
  const timesMoved = new Map<string, number>();
  const cost = (p: Placement) => 1 + (timesMoved.get(keyOf(p)) ?? 0) * 0.5;
  let sinceBest = 0;

  while (bestMissing.length > 0 && missing.length > 0 && sinceBest < 600) {
    sinceBest++;
    const [m] = missing.splice(Math.floor(rnd() * missing.length), 1);
    const section = state.sectionById.get(m.sectionId)!;
    let pick: { slot: Slot; room: string; eject: Placement[]; cost: number } | null = null;
    for (const slot of state.slots) {
      const b = state.blockers(section, slot, locked, cost);
      if (!b) continue;
      const c = b.eject.reduce((s, p) => s + cost(p), 0) + rnd() * 0.5;
      if (!pick || c < pick.cost) pick = { slot, room: b.room, eject: b.eject, cost: c };
    }
    if (!pick) {
      // nothing could ever make room for it: set it aside for good
      missing.push(m);
      if (missing.every((x) => x.sectionId === m.sectionId)) break;
      continue;
    }
    pick.eject.forEach((p) => {
      state.remove(p);
      timesMoved.set(keyOf(p), (timesMoved.get(keyOf(p)) ?? 0) + 1);
      missing.push({ sectionId: p.sectionId, session: p.session });
    });
    state.place(section, m.session, pick.slot, pick.room);
    if (missing.length < bestMissing.length) {
      bestSnapshot = [...state.placements];
      bestMissing = [...missing];
      sinceBest = 0;
    }
  }
  if (missing.length !== bestMissing.length) state.restore(bestSnapshot);
  missing = bestMissing;

  // sessions are identified by number everywhere else (locks, teacher
  // initials, the editor), so report exactly the ones that are missing
  const unplaced: Unplaced[] = missing
    .sort((a, b) => a.sectionId.localeCompare(b.sectionId) || a.session - b.session)
    .map((m) => {
      const reasons: Record<string, number> = {};
      const section = state.sectionById.get(m.sectionId)!;
      for (const slot of state.slots) {
        const fit = state.tryFit(section, slot);
        if ("reason" in fit) reasons[fit.reason] = (reasons[fit.reason] ?? 0) + 1;
      }
      return { ...m, reasons };
    });

  /* --- polish: random re-placements that do not worsen the soft score --- */
  let soft = softScore(input, state.placements);
  for (let i = 0; i < 1200 && state.placements.length > 0; i++) {
    const pl = state.placements[Math.floor(rnd() * state.placements.length)];
    if (locked.has(keyOf(pl))) continue;
    const section = state.sectionById.get(pl.sectionId)!;
    const alt = state.slots[Math.floor(rnd() * state.slots.length)];
    if (alt.day === pl.day && alt.period === pl.period) continue;
    state.remove(pl);
    const fit = state.tryFit(section, alt);
    if ("reason" in fit) {
      state.place(section, pl.session, pl, pl.room);
      continue;
    }
    const moved = state.place(section, pl.session, alt, fit.room);
    const trial = softScore(input, state.placements);
    if (trial <= soft) soft = trial;
    else {
      state.remove(moved);
      state.place(section, pl.session, pl, pl.room);
    }
  }

  return { placements: [...state.placements], unplaced, soft };
}

function* attempts(input: SolveInput, opts?: SolveOptions): Generator<number, SolveResult> {
  const started = Date.now();
  const restarts = opts?.restarts ?? 4;
  let best: Attempt | null = null;
  let used = 0;
  while (used < restarts) {
    yield used + 1;
    const a = runAttempt(input, (opts?.seed ?? 12345) + used * 7919, opts?.fixed ?? []);
    used++;
    if (better(a, best)) best = a;
    if (best!.unplaced.length === 0 && used >= 2) break; // good enough, stop early
  }
  return {
    placements: best?.placements ?? [],
    unplaced: best?.unplaced ?? [],
    softScore: best?.soft ?? 0,
    restartsUsed: used,
    elapsedMs: Date.now() - started,
  };
}

export function solve(input: SolveInput, opts?: SolveOptions): SolveResult {
  const run = attempts(input, opts);
  let step = run.next();
  while (!step.done) step = run.next();
  return step.value;
}

/** Same result as solve(), but lets the page repaint between attempts. */
export async function solveInSteps(
  input: SolveInput,
  opts: SolveOptions,
  onAttempt: (attempt: number) => void
): Promise<SolveResult> {
  const run = attempts(input, opts);
  let step = run.next();
  while (!step.done) {
    onAttempt(step.value);
    await new Promise((r) => setTimeout(r, 20));
    step = run.next();
  }
  return step.value;
}
