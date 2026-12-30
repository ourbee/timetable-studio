/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Ways out of a clash. For any clash on the board this looks for:
//   room     another room at the same time
//   rooms    an exchange of rooms between classes at the same time
//   time     a free time for one of the classes
//   swap     two classes exchanging their times
//   chain    a time for one class once another has made way
//   teacher  a free colleague, or two teachers exchanging classes
// Every class a suggestion moves fits its new place completely, by the solver's
// own rules, so a suggestion never causes a new clash. Locked classes stay put.

import { Clash, Comfort, State, findClashes, keyOf } from "./engine";
import { buildClashSets } from "./plan";
import { Placement, Section, SolveInput } from "./types";

export type TeacherChange = { key: string; from: string; to: string }; // initials

export type Fix = {
  kind: "room" | "rooms" | "time" | "swap" | "chain" | "teacher";
  moves: Placement[]; // the new places of the classes that move
  teachers: TeacherChange[];
  comfort: number; // change in the comfort score; below 0 means a better week
};

export type Suggestion = Fix & { clears: number }; // how many clashes fewer

const MOST_MOVED = 3; // rooms changed in one exchange
const MOST_EJECTED = 2; // classes that make way for one

/** The board with every class on it, for trying things out. */
class Board {
  readonly state: State;
  private readonly comfort: Comfort;
  private readonly input: SolveInput;
  private readonly locks: Set<string>;

  constructor(input: SolveInput, placements: Placement[], locks: Set<string>) {
    this.input = input;
    this.locks = locks;
    this.state = new State(input, buildClashSets(input.sections));
    this.comfort = new Comfort(input);
    placements.forEach((pl) => {
      const section = this.state.sectionById.get(pl.sectionId);
      if (!section || this.state.placed.has(keyOf(pl)) || !this.state.spanPeriods(section, pl)) return;
      this.put(pl);
    });
  }

  private section(pl: Placement) {
    return this.state.sectionById.get(pl.sectionId)!;
  }

  private put(pl: Placement): Placement {
    this.comfort.add(pl);
    return this.state.place(this.section(pl), pl.session, pl, pl.room);
  }

  private lift(pl: Placement) {
    this.comfort.remove(pl);
    this.state.remove(pl);
  }

  /** Runs a trial with some classes off the board, then puts everything back. */
  private without<T>(lifted: Placement[], trial: () => T): T {
    lifted.forEach((p) => this.lift(p));
    const result = trial();
    lifted.forEach((p) => {
      this.comfort.add(p);
      this.state.putBack(p);
    });
    return result;
  }

  private with<T>(added: Placement[], trial: () => T): T {
    const placed = added.map((p) => this.put(p));
    const result = trial();
    placed.reverse().forEach((p) => this.lift(p));
    return result;
  }

  private fixedInTime(pl: Placement): boolean {
    const unit = this.state.unit(this.section(pl));
    return (
      !!this.state.fixedSlot(unit, pl.session) || this.state.partners(pl).some((p) => this.locks.has(keyOf(p)))
    );
  }

  private fit(pl: Placement, slot: { day: string; period: number }): Placement[] | null {
    const unit = this.state.unit(this.section(pl));
    const fit = this.state.fit(unit, slot, pl.session);
    if ("reason" in fit) return null;
    return unit.map((s, i) => ({
      sectionId: s.id,
      session: pl.session,
      day: slot.day,
      period: slot.period,
      room: fit.rooms[i],
    }));
  }

  /** The class in another room at the same time, moving others along if need be. */
  rooms(pl: Placement): Fix | null {
    if (this.locks.has(keyOf(pl))) return null;
    const before = this.comfort.total;
    for (let most = 1; most <= MOST_MOVED; most++) {
      const moves = this.shift(pl, most, new Set([pl]));
      if (!moves) continue;
      const old = moves.map((m) => this.state.placed.get(keyOf(m))!);
      const comfort = this.without(old, () => this.with(moves, () => this.comfort.total - before));
      return { kind: moves.length > 1 ? "rooms" : "room", moves, teachers: [], comfort };
    }
    return null;
  }

  private shift(pl: Placement, most: number, seen: Set<Placement>): Placement[] | null {
    const section = this.section(pl);
    const span = this.state.spanPeriods(section, pl)!;
    return this.without([pl], () => {
      const options = this.state
        .roomsFor(section)
        .filter((room) => room !== pl.room && !span.some((p) => this.state.isClosed(room, pl.day, p)))
        .map((room) => ({
          room,
          users: [
            ...new Set(
              span.flatMap((p) =>
                (this.state.slotPlacements.get(`${pl.day}|${p}`) ?? []).filter((o) => o.room === room)
              )
            ),
          ],
        }));
      const free = options.find((o) => o.users.length === 0);
      if (free) return [{ ...pl, room: free.room }];
      if (most === 1) return null;
      for (const { room, users } of options) {
        const [user] = users;
        if (users.length > 1 || seen.has(user) || this.locks.has(keyOf(user))) continue;
        const here = { ...pl, room };
        const rest = this.with([here], () => this.shift(user, most - 1, new Set([...seen, user])));
        if (rest) return [here, ...rest];
      }
      return null;
    });
  }

  /** Every other time that would take the class as things stand, best first. */
  times(pl: Placement): Fix[] {
    if (this.fixedInTime(pl)) return [];
    const before = this.comfort.total;
    return this.without(this.state.partners(pl), () =>
      this.state.slots.flatMap((slot): Fix[] => {
        if (slot.day === pl.day && slot.period === pl.period) return [];
        const moves = this.fit(pl, slot);
        if (!moves) return [];
        return [{ kind: "time", moves, teachers: [], comfort: this.with(moves, () => this.comfort.total - before) }];
      })
    ).sort((a, b) => a.comfort - b.comfort);
  }

  /** The best exchange of times with any other class. */
  swap(pl: Placement): Fix | null {
    if (this.fixedInTime(pl)) return null;
    const before = this.comfort.total;
    const mine = this.state.partners(pl);
    let best: Fix | null = null;
    for (const other of [...this.state.placements]) {
      if (mine.includes(other) || (other.day === pl.day && other.period === pl.period)) continue;
      if (this.fixedInTime(other)) continue;
      const fix = this.without([...mine, ...this.state.partners(other)], (): Fix | null => {
        const there = this.fit(pl, other);
        if (!there) return null;
        return this.with(there, () => {
          const here = this.fit(other, pl);
          if (!here) return null;
          const comfort = this.with(here, () => this.comfort.total - before);
          return { kind: "swap", moves: [...there, ...here], teachers: [], comfort };
        });
      });
      if (fix && (!best || fix.comfort < best.comfort)) best = fix;
    }
    return best;
  }

  /** A time for the class that opens up once one or two others have moved. */
  chain(pl: Placement): Fix | null {
    if (this.fixedInTime(pl)) return null;
    const before = this.comfort.total;
    const unit = this.state.unit(this.section(pl));
    return this.without(this.state.partners(pl), () => {
      let best: Fix | null = null;
      for (const slot of this.state.slots) {
        const found = this.state.blockers(unit, slot, pl.session, this.locks, () => 1);
        if (!found || found.eject.length === 0 || found.eject.length > MOST_EJECTED) continue;
        if (found.eject.some((p) => this.fixedInTime(p))) continue;
        const fix = this.without(found.eject, (): Fix | null => {
          const moves = this.fit(pl, slot);
          if (!moves) return null;
          return this.with(moves, () => {
            const rest = this.rehouse(found.eject);
            if (!rest) return null;
            const comfort = this.with(rest, () => this.comfort.total - before);
            return { kind: "chain", moves: [...moves, ...rest], teachers: [], comfort };
          });
        });
        if (fix && (!best || fix.comfort < best.comfort)) best = fix;
      }
      return best;
    });
  }

  /** The most comfortable free time for each class in turn, or null if one has none. */
  private rehouse(list: Placement[]): Placement[] | null {
    const [first, ...others] = list;
    if (!first) return [];
    const unit = this.state.unit(this.section(first)).map((s) => s.id);
    let best: { moves: Placement[]; score: number } | null = null;
    for (const slot of this.state.slots) {
      const moves = this.fit(first, slot);
      if (!moves) continue;
      const score = this.with(moves, () => this.comfort.total);
      if (!best || score < best.score) best = { moves, score };
    }
    if (!best) return null;
    const { moves } = best;
    const rest = this.with(moves, () => this.rehouse(others.filter((o) => !unit.includes(o.sectionId))));
    return rest && [...moves, ...rest];
  }

  /** Other teachers for a class whose own teacher cannot take it. */
  teachers(pl: Placement): Fix[] {
    const { state } = this;
    const { teachers, eligible } = this.input.staff;
    const key = keyOf(pl);
    const span = state.spanPeriods(this.section(pl), pl)!;
    const load = new Map<number, number>();
    const takes = new Set<number>(); // who already has other classes of this paper
    state.placements.forEach((p) =>
      state.teachersOf(keyOf(p)).forEach((t) => {
        load.set(t, (load.get(t) ?? 0) + 1);
        if (p.sectionId === pl.sectionId) takes.add(t);
      })
    );
    const can = (t: number, section: string) => eligible[section]?.includes(t) ?? false;
    const out: Fix[] = [];
    for (const old of state.teachersOf(key)) {
      const inTrouble = this.without([pl], () => state.teacherProblem(old, pl.day, span));
      if (!inTrouble) continue;
      const fit = (t: number, at: Placement, leaveOut: Placement) =>
        !state.teacherProblem(t, at.day, state.spanPeriods(this.section(at), at)!, new Set([at, leaveOut]));
      const others = (eligible[pl.sectionId] ?? []).filter(
        (t) => !state.teachersOf(key).includes(t) && fit(t, pl, pl)
      );
      const change = (k: string, from: number, to: number): TeacherChange => ({
        key: k,
        from: teachers[from].initials,
        to: teachers[to].initials,
      });
      const rank = (t: number) => (takes.has(t) ? 0 : 1000) + (load.get(t) ?? 0);
      others
        .filter((t) => !teachers[t].maxPerWeek || (load.get(t) ?? 0) < teachers[t].maxPerWeek)
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, 1)
        .forEach((t) => out.push({ kind: "teacher", moves: [], teachers: [change(key, old, t)], comfort: 0 }));
      // an exchange leaves everybody with as many classes as before
      const trade = [...state.placements]
        .filter((o) => o !== pl && can(old, o.sectionId))
        .sort((a, b) => Number(b.sectionId === pl.sectionId) - Number(a.sectionId === pl.sectionId))
        .flatMap((o) => {
          const theirs = state.teachersOf(keyOf(o));
          if (theirs.length !== 1 || !others.includes(theirs[0]) || !fit(old, o, pl)) return [];
          return [{ o, t: theirs[0] }];
        })[0];
      if (trade)
        out.push({
          kind: "teacher",
          moves: [],
          teachers: [change(key, old, trade.t), change(keyOf(trade.o), trade.t, old)],
          comfort: 0,
        });
    }
    return out;
  }
}

/** The input as it is once some classes have changed hands. */
function withTeachers(input: SolveInput, changes: TeacherChange[]): SolveInput {
  if (changes.length === 0) return input;
  const index = new Map(input.staff.teachers.map((t, i) => [t.initials, i]));
  const allotted = { ...input.staff.allotted };
  changes.forEach(({ key, from, to }) => {
    allotted[key] = (allotted[key] ?? []).map((t) => (t === index.get(from) ? index.get(to)! : t));
  });
  return { ...input, staff: { ...input.staff, allotted } };
}

export function applyMoves(placements: Placement[], fix: Fix): Placement[] {
  const moved = new Map(fix.moves.map((m) => [keyOf(m), m]));
  return placements.map((p) => moved.get(keyOf(p)) ?? p);
}

/** The initials typed on the Teachers page, after the change. */
export function applyTeachers(initials: Record<string, string>, fix: Fix): Record<string, string> {
  const out = { ...initials };
  fix.teachers.forEach(({ key, from, to }) => {
    out[key] = (out[key] ?? "")
      .split(",")
      .map((x) => (x.trim().toLowerCase() === from.toLowerCase() ? to : x.trim()))
      .join(", ");
  });
  return out;
}

/** The board's classes named in a clash; the ones in most clashes come first. */
function movers(board: Board, clash: Clash, all: Clash[]): Placement[] {
  const trouble = (p: Placement) => all.filter((c) => c.keys.includes(keyOf(p))).length;
  return clash.keys
    .flatMap((k) => board.state.placed.get(k) ?? [])
    .map((p) => ({ p, n: trouble(p) }))
    .sort((a, b) => b.n - a.n)
    .map(({ p }) => p);
}

const best = (fixes: (Fix | null)[]): Fix[] =>
  fixes
    .filter((f): f is Fix => f !== null)
    .sort((a, b) => a.moves.length - b.moves.length || a.comfort - b.comfort);

/** What could be done about one clash: a few different ideas, the least upheaval first. */
export function suggestFixes(
  input: SolveInput,
  placements: Placement[],
  clash: Clash,
  locks: Set<string>
): Suggestion[] {
  const all = findClashes(input, placements);
  const board = new Board(input, placements, locks);
  const who = movers(board, clash, all).slice(0, 4);
  const rooms = clash.kind === "room" ? best(who.map((p) => board.rooms(p))) : [];
  const times = who.flatMap((p) => board.times(p).slice(0, 1)).sort((a, b) => a.comfort - b.comfort);
  const teachers = clash.kind === "teacher" ? who.flatMap((p) => board.teachers(p)) : [];
  const swaps = best(who.slice(0, 2).map((p) => board.swap(p)));
  const useful = (fixes: Fix[]): Suggestion[] =>
    fixes.flatMap((fix) => {
      const left = findClashes(withTeachers(input, fix.teachers), applyMoves(placements, fix)).length;
      return left < all.length ? [{ ...fix, clears: all.length - left }] : [];
    });
  const simple = useful([...rooms.slice(0, 2), ...times.slice(0, 2), ...teachers.slice(0, 2), ...swaps.slice(0, 1)]);
  // only when nothing simpler helps: others make way
  return simple.length > 0 ? simple : useful(best(who.map((p) => board.chain(p)))).slice(0, 2);
}

/** Ideas for one clash in the order fixAll should try them, worked out only as needed. */
function* ideas(board: Board, clash: Clash, who: Placement[]): Generator<Fix> {
  if (clash.kind === "room") yield* best(who.map((p) => board.rooms(p)));
  for (const p of who) yield* board.times(p).slice(0, 1);
  for (const p of who) yield* best([board.swap(p)]);
  for (const p of who) yield* best([board.chain(p)]);
}

/**
 * Clear every clash that moves alone can clear, disturbing as little as it can.
 * Teachers keep their classes: who takes what is for the departments to say.
 */
export async function fixAll(
  input: SolveInput,
  start: Placement[],
  locks: Set<string>,
  onProgress?: (left: number) => void
): Promise<Placement[]> {
  let placements = start;
  let clashes = findClashes(input, placements);
  const stuck = new Set<string>();
  // a class that moves for another reason may leave its room clash behind too,
  // so rooms come last
  const next = () =>
    [...clashes]
      .sort((a, b) => Number(a.kind === "room") - Number(b.kind === "room"))
      .find((c) => !stuck.has(c.text));
  for (let clash = next(); clash; clash = next()) {
    if (onProgress) {
      onProgress(clashes.length);
      await new Promise((r) => setTimeout(r)); // let the page repaint
    }
    const board = new Board(input, placements, locks);
    let better: { placements: Placement[]; clashes: Clash[] } | null = null;
    for (const fix of ideas(board, clash, movers(board, clash, clashes))) {
      const after = applyMoves(placements, fix);
      const left = findClashes(input, after);
      if (left.length >= clashes.length) continue;
      better = { placements: after, clashes: left };
      break;
    }
    if (better) {
      ({ placements, clashes } = better);
      stuck.clear(); // every move may open a way for the others
    } else stuck.add(clash.text);
  }
  return placements;
}

/** A suggestion in one line: 'Move “PHI-I SEC” to Wednesday P7, room 209'. */
export function describeFix(fix: Fix, sections: Section[], placements: Placement[]): string {
  const labels = new Map(sections.map((s) => [s.id, s.label]));
  const name = (key: string) => `“${labels.get(key.slice(0, key.lastIndexOf("#"))) ?? key}”`;
  const at = (m: Placement) => `${name(keyOf(m))} to ${m.day} P${m.period}, room ${m.room}`;
  const when = (key: string) => {
    const p = placements.find((x) => keyOf(x) === key);
    return p ? ` (${p.day} P${p.period})` : "";
  };
  const [first, ...rest] = fix.moves;
  switch (fix.kind) {
    case "room":
      return `Same time, another room: ${name(keyOf(first))} to ${first.room}`;
    case "rooms":
      return `Same time, change rooms: ${fix.moves.map((m) => `${name(keyOf(m))} to ${m.room}`).join(", then ")}`;
    case "time":
      return `Move ${fix.moves.map(at).join("; with it ")}`;
    case "swap":
      return `Exchange times: ${fix.moves.map(at).join("; ")}`;
    case "chain":
      return `Move ${at(first)}, and make way for it: ${rest.map(at).join("; ")}`;
    case "teacher":
      return fix.teachers.length > 1
        ? `Exchange teachers: ${fix.teachers.map((t) => `${name(t.key)}${when(t.key)} to ${t.to}`).join(", ")}`
        : `Same time, another teacher: ${name(fix.teachers[0].key)} to ${fix.teachers[0].to}, who is free then`;
  }
}
