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
//      (student gaps, same-day repeats, department imbalance, classes away
//      from their department's home rooms).
// Sections that must meet at the same time form one UNIT: they are placed,
// moved and displaced together. Nearly every unit is a single section.
// Steps 1 and 2 run several times with different seeds; the best result is then
// polished until more moves stop paying off. Sessions the user has locked are
// placed first and never touched.

import { isHomeRoom, roomOpenTo } from "@/lib/model/staffing";
import { covers, parseTimes } from "@/lib/model/times";
import { RoomRow, normName } from "@/lib/model/types";
import { buildClashSets } from "./plan";
import { Staff } from "./staff";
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
type Session = { sectionId: string; session: number };

export const keyOf = (p: Session) => `${p.sectionId}#${p.session}`;

// tryFit's reasons, which the editor turns into fuller explanations
const WHY = {
  fixed: "its day and time are fixed on the Papers sheet",
  span: "it would run past the end of the day or into the break",
  sameDay: "this class already meets that day",
  itself: "another session of this class is already at that time",
  students: "students are already in another class of their bundle",
  inRow: "the department's teachers would have too many classes in a row",
  dayLimit: "the department's teachers have reached their daily limit",
  staff: "the department has no free teacher in that slot",
  room: "no suitable room is free",
  teacherAway: "its teacher is off or unavailable then",
  teacherBusy: "its teacher is taking another class then",
  teacherDay: "its teacher would have too many classes that day",
  teacherRow: "its teacher would have too many classes in a row",
};

type Failure = { reason: string; section: Section };

export type ClashKind = "room" | "students" | "teacher" | "time";

/** Something wrong on the board, and the classes that could move to put it right. */
export type Clash = {
  kind: ClashKind;
  keys: string[]; // "sectionId#session": the class itself first, then those it collides with
  text: string;
};

type Problem = { kind: ClashKind; why: string; others: Placement[] };

export class State {
  readonly input: SolveInput;
  readonly clash: Map<string, Set<string>>;
  readonly staff: Staff;
  readonly sectionById = new Map<string, Section>();
  readonly slots: Slot[] = [];
  readonly periodsByDay = new Map<string, number[]>();
  readonly hasHomes: boolean;
  private readonly units = new Map<string, Section[]>(); // section → everything it meets with
  private readonly closed = new Set<string>(); // "day|period|room" that cannot be used
  private readonly deptKey = new Map<string, string>(); // section → normalised department
  private readonly rooms = new Map<string, string[]>(); // section → usable rooms, best first
  // occupancy
  roomBusy = new Map<string, Placement>(); // "day|period|room"
  slotPlacements = new Map<string, Placement[]>(); // "day|period"
  deptCount = new Map<string, number>(); // "dept|day|period" → count
  dayCount = new Map<string, number>(); // "sectionId|day" → sessions that day
  placed = new Map<string, Placement>(); // "sectionId#session"
  private readonly staffLoad = new Map<string, number[]>(); // "teachers|day" → classes per period
  private readonly allotted: Map<string, number[]>; // "sectionId#session" → its own teachers
  private readonly teacherDays = new Map<string, Placement[]>(); // "teacher|day" → their classes
  placements: Placement[] = [];

  constructor(input: SolveInput, clash: Map<string, Set<string>>) {
    this.input = input;
    this.clash = clash;
    this.staff = new Staff(input);
    this.allotted = new Map(Object.entries(input.staff.allotted));
    this.hasHomes = input.rooms.some((r) => (r.homeDepartments ?? []).length > 0);
    const together = new Map<string, Section[]>();
    input.sections.forEach((s) => {
      this.sectionById.set(s.id, s);
      this.deptKey.set(s.id, normName(s.department));
      const unit = (s.together && together.get(s.together)) || [];
      unit.push(s);
      if (s.together) together.set(s.together, unit);
      this.units.set(s.id, unit);
    });
    // the biggest class of a unit picks its room first
    together.forEach((unit) => unit.sort((a, b) => (b.size ?? 0) - (a.size ?? 0)));
    input.days.forEach((d) => {
      this.periodsByDay.set(d.day, d.periods);
      d.periods.forEach((p) => this.slots.push({ day: d.day, period: p }));
    });
    input.rooms.forEach((r) => {
      const { times } = parseTimes(r.unavailable);
      if (times.length === 0) return;
      this.slots.forEach(({ day, period }) => {
        if (covers(times, day, period)) this.closed.add(`${day}|${period}|${r.room}`);
      });
    });
  }

  dept(section: Section): string {
    return this.deptKey.get(section.id)!;
  }

  /** The sections that meet at the same time as this one, itself included. */
  unit(section: Section): Section[] {
    return this.units.get(section.id)!;
  }

  /** The placed classes that share this one's time by rule, itself included. */
  partners(pl: Placement): Placement[] {
    const unit = this.units.get(pl.sectionId)!;
    if (unit.length === 1) return [pl];
    return unit.flatMap((s) => this.placed.get(keyOf({ sectionId: s.id, session: pl.session })) ?? []);
  }

  /** Where this weekly class of the unit has to be, if the data says so. */
  fixedSlot(unit: Section[], session: number): Slot | undefined {
    for (const s of unit) if (s.fixed?.[session]) return s.fixed[session];
  }

  /** Rooms of the right type and size, most suitable first. */
  roomsFor(section: Section): string[] {
    const known = this.rooms.get(section.id);
    if (known) return known;
    const need = section.size ?? 0;
    const type = (r: RoomRow) => (r.type === "" || normName(r.type) === "lecture" ? 0 : 1);
    const home = (r: RoomRow) => (isHomeRoom(r, section.department) ? 0 : 1);
    const claimed = (r: RoomRow) => ((r.homeDepartments ?? []).length > 0 ? 1 : 0);
    const list = this.input.rooms
      .filter((r) => !section.roomType || normName(r.type) === normName(section.roomType))
      .filter((r) => r.capacity >= need && roomOpenTo(r, section.department))
      .sort(
        (a, b) =>
          home(a) - home(b) || // the department's own rooms first
          // untyped classes prefer ordinary lecture rooms, keeping labs and
          // seminar halls free for the classes that truly need them
          (section.roomType ? 0 : type(a) - type(b)) ||
          claimed(a) - claimed(b) || // then rooms that are nobody's home
          a.capacity - b.capacity // then best fit: smallest adequate
      )
      .map((r) => r.room);
    this.rooms.set(section.id, list);
    return list;
  }

  roomFree(room: string, day: string, period: number): boolean {
    const key = `${day}|${period}|${room}`;
    return !this.roomBusy.has(key) && !this.closed.has(key);
  }

  isClosed(room: string, day: string, period: number): boolean {
    return this.closed.has(`${day}|${period}|${room}`);
  }

  onBreak(semester: number, day: string, period: number): boolean {
    return this.input.breaks[semester]?.[day]?.includes(period) ?? false;
  }

  /** The periods a session would fill, or null if it leaves the day or hits a break. */
  spanPeriods(section: Section, slot: Slot): number[] | null {
    const periods = this.periodsByDay.get(slot.day);
    if (!periods) return null; // the day has since been switched off
    const span: number[] = [];
    for (let k = 0; k < section.periodsPerSession; k++) {
      const p = slot.period + k;
      if (!periods.includes(p) || this.onBreak(section.semester, slot.day, p)) return null;
      span.push(p);
    }
    return span;
  }

  /** How many classes the section's teachers already have between them that day. */
  private staffDay(section: Section, day: string, leaveOut?: Set<Placement>): Placement[] {
    return this.placements.filter(
      (p) => p.day === day && !leaveOut?.has(p) && this.staff.sameTeachers(p.sectionId, section.id)
    );
  }

  /**
   * A stretch of periods around the span in which the section's teachers would
   * have more classes than they can take without exceeding their limit in a row.
   */
  private tooManyInRow(section: Section, day: string, span: number[]): { from: number; to: number } | null {
    const load = this.staffLoad.get(`${this.staff.keyOf(section.id)}|${day}`) ?? [];
    const last = span[span.length - 1];
    for (const length of this.staff.stretches(section.id)) {
      for (let from = Math.max(1, span[0] - length + 1); from <= last; from++) {
        let n = 0;
        for (let p = from; p < from + length; p++) n += (load[p] ?? 0) + (p >= span[0] && p <= last ? 1 : 0);
        if (n >= length && n > this.staff.rowCap(section.id, day, from, length)) return { from, to: from + length - 1 };
      }
    }
    return null;
  }

  /** The teachers allotted to this weekly class; empty while nobody is. */
  teachersOf(key: string): number[] {
    return this.allotted.get(key) ?? [];
  }

  classesOf(teacher: number, day: string): Placement[] {
    return this.teacherDays.get(`${teacher}|${day}`) ?? [];
  }

  /** What stops this teacher from taking a class then, given the rest of their day. */
  teacherProblem(
    teacher: number,
    day: string,
    span: number[],
    leaveOut?: Set<Placement>
  ): { why: string; others: Placement[] } | null {
    const t = this.input.staff.teachers[teacher];
    if (span.some((p) => t.away.has(`${day}|${p}`))) return { why: WHY.teacherAway, others: [] };
    const today = this.classesOf(teacher, day).filter((o) => !leaveOut?.has(o));
    const covers = (o: Placement, p: number) =>
      p >= o.period && p < o.period + this.sectionById.get(o.sectionId)!.periodsPerSession;
    const busy = today.filter((o) => span.some((p) => covers(o, p)));
    if (busy.length > 0) return { why: WHY.teacherBusy, others: busy };
    if (t.maxPerDay > 0 && today.length >= t.maxPerDay) return { why: WHY.teacherDay, others: today };
    let from = span[0];
    let to = span[span.length - 1];
    while (today.some((o) => covers(o, from - 1))) from--;
    while (today.some((o) => covers(o, to + 1))) to++;
    if (to - from + 1 > t.maxInRow && to - from + 1 > span.length)
      return { why: WHY.teacherRow, others: today.filter((o) => o.period <= to && o.period >= from) };
    return null;
  }

  private addLoad(section: Section, day: string, periods: number[], by: 1 | -1) {
    const key = this.staff.keyOf(section.id);
    if (key === undefined) return;
    let load = this.staffLoad.get(`${key}|${day}`);
    if (!load) this.staffLoad.set(`${key}|${day}`, (load = []));
    for (const p of periods) load[p] = (load[p] ?? 0) + by;
  }

  /** Returns a free suitable room for the whole span, or a failure reason. */
  tryFit(section: Section, slot: Slot, session: number): { room: string } | { reason: string } {
    const fixed = section.fixed?.[session];
    if (fixed && (fixed.day !== slot.day || fixed.period !== slot.period)) return { reason: WHY.fixed };
    const span = this.spanPeriods(section, slot);
    if (!span) return { reason: WHY.span };

    if (this.input.onePaperSessionPerDay && (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) > 0)
      return { reason: WHY.sameDay };

    const clashes = this.clash.get(section.id);
    for (const p of span) {
      const sharing = [section.id]; // classes competing for the same teachers
      for (const other of this.slotPlacements.get(`${slot.day}|${p}`) ?? []) {
        // the same students attend every session of a section, so two sessions
        // of one section must never overlap — even when the one-session-per-day
        // rule is relaxed
        if (other.sectionId === section.id) return { reason: WHY.itself };
        if (clashes?.has(other.sectionId)) return { reason: WHY.students };
        if (this.staff.linked(other.sectionId, section.id)) sharing.push(other.sectionId);
      }
      if (!this.staff.enough(sharing, slot.day, p)) return { reason: WHY.staff };
    }
    const cap = this.staff.dayCap(section.id, slot.day);
    if (cap !== Infinity && this.staffDay(section, slot.day).length >= cap) return { reason: WHY.dayLimit };
    if (this.tooManyInRow(section, slot.day, span)) return { reason: WHY.inRow };
    for (const t of this.teachersOf(keyOf({ sectionId: section.id, session }))) {
      const problem = this.teacherProblem(t, slot.day, span);
      if (problem) return { reason: problem.why };
    }

    // a single room must be free across the whole span
    for (const room of this.roomsFor(section)) {
      if (span.every((p) => this.roomFree(room, slot.day, p))) return { room };
    }
    return { reason: WHY.room };
  }

  /**
   * Everything wrong with a class at this time, rooms aside. tryFit stops at
   * the first problem, which is enough to rule a slot out; a list of clashes
   * must not let one problem hide another.
   */
  problems(section: Section, slot: Slot, session: number): Problem[] {
    const out: Problem[] = [];
    const add = (kind: ClashKind, why: string, others: Iterable<Placement> = []) =>
      out.push({ kind, why, others: [...others] });
    const fixed = section.fixed?.[session];
    if (fixed && (fixed.day !== slot.day || fixed.period !== slot.period)) add("time", WHY.fixed);
    const span = this.spanPeriods(section, slot);
    if (!span) {
      add("time", WHY.span);
      return out;
    }
    const today = this.placements.filter((p) => p.day === slot.day);
    if (this.input.onePaperSessionPerDay && (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) > 0)
      add("time", WHY.sameDay, today.filter((p) => p.sectionId === section.id));
    const clashes = this.clash.get(section.id);
    const itself = new Set<Placement>();
    const same = new Set<Placement>(); // classes the same students are in
    const short = new Set<Placement>(); // classes competing for too few teachers
    let noStaff = false;
    for (const p of span) {
      const here = this.slotPlacements.get(`${slot.day}|${p}`) ?? [];
      here.forEach((o) => {
        if (o.sectionId === section.id) itself.add(o);
        else if (clashes?.has(o.sectionId)) same.add(o);
      });
      const sharing = here.filter((o) => this.staff.linked(o.sectionId, section.id));
      if (this.staff.enough([section.id, ...sharing.map((o) => o.sectionId)], slot.day, p)) continue;
      noStaff = true;
      sharing.forEach((o) => short.add(o));
    }
    if (itself.size > 0) add("students", WHY.itself, itself);
    if (same.size > 0) {
      const labels = new Set([...same].map((o) => this.sectionById.get(o.sectionId)!.label));
      add("students", `the same students may also be in “${[...labels].join("”, “")}”`, same);
    }

    // a named teacher's own trouble says more than the department's as a whole
    const named = this.teachersOf(keyOf({ sectionId: section.id, session })).flatMap((t) => {
      const problem = this.teacherProblem(t, slot.day, span);
      return problem ? [{ ...problem, t }] : [];
    });
    named.forEach(({ t, why, others }) => {
      const { initials, maxPerDay, maxInRow } = this.input.staff.teachers[t];
      const names = others.map((o) => this.sectionById.get(o.sectionId)!.label).join("”, “");
      const text =
        why === WHY.teacherBusy
          ? `${initials} is also teaching “${names}” then`
          : why === WHY.teacherAway
            ? `${initials} is off or unavailable then`
            : why === WHY.teacherDay
              ? `${initials} would have more than ${maxPerDay} classes that day`
              : `${initials} would have more than ${maxInRow} classes in a row`;
      add("teacher", text, others);
    });
    const colleagues = () => today.filter((o) => this.staff.sameTeachers(o.sectionId, section.id));
    if (noStaff && !named.some((n) => n.why === WHY.teacherBusy)) add("teacher", WHY.staff, short);
    const cap = this.staff.dayCap(section.id, slot.day);
    if (cap !== Infinity && this.staffDay(section, slot.day).length >= cap) add("teacher", WHY.dayLimit, colleagues());
    if (this.tooManyInRow(section, slot.day, span) && !named.some((n) => n.why === WHY.teacherRow))
      add("teacher", WHY.inRow, colleagues());
    return out;
  }

  /** tryFit for everything that meets together. `wanted` asks for certain rooms. */
  fit(
    unit: Section[],
    slot: Slot,
    session: number,
    wanted?: Map<string, string>
  ): { rooms: string[] } | Failure {
    const rooms: string[] = [];
    const trial: Placement[] = [];
    let failure: Failure | null = null;
    for (const section of unit) {
      const fit = this.tryFit(section, slot, session);
      if ("reason" in fit) {
        failure = { reason: fit.reason, section };
        break;
      }
      let room = fit.room;
      const ask = wanted?.get(section.id);
      if (ask !== undefined && ask !== room) {
        const span = this.spanPeriods(section, slot)!;
        if (!this.roomsFor(section).includes(ask) || !span.every((p) => this.roomFree(ask, slot.day, p))) {
          failure = { reason: WHY.room, section };
          break;
        }
        room = ask;
      }
      rooms.push(room);
      // the next one must fit alongside this one
      if (unit.length > 1) trial.push(this.place(section, session, slot, room));
    }
    trial.reverse().forEach((pl) => this.remove(pl));
    return failure ?? { rooms };
  }

  placeUnit(unit: Section[], session: number, slot: Slot, rooms: string[]): Placement[] {
    return unit.map((s, i) => this.place(s, session, slot, rooms[i]));
  }

  /**
   * What would have to move for this session to take the slot? Null when
   * nothing could make it fit (off the grid, no teacher at all then, no room
   * big enough) or when a session that may not move is in the way.
   */
  blockers(
    unit: Section[],
    slot: Slot,
    session: number,
    frozen: Set<string>,
    cost: (p: Placement) => number
  ): { rooms: string[]; eject: Placement[] } | null {
    const fixed = this.fixedSlot(unit, session);
    if (fixed && (fixed.day !== slot.day || fixed.period !== slot.period)) return null;
    const eject = new Set<Placement>();
    const push = (p: Placement) => this.partners(p).forEach((q) => eject.add(q));
    const cheapest = (list: Placement[]) => list.sort((a, b) => cost(a) - cost(b));

    for (const section of unit) {
      const span = this.spanPeriods(section, slot);
      if (!span) return null;
      const clashes = this.clash.get(section.id);
      if (this.input.onePaperSessionPerDay && (this.dayCount.get(`${section.id}|${slot.day}`) ?? 0) > 0)
        this.placements.forEach((p) => {
          if (p.sectionId === section.id && p.day === slot.day) push(p);
        });
      for (const p of span)
        for (const other of this.slotPlacements.get(`${slot.day}|${p}`) ?? [])
          if (other.sectionId === section.id || clashes?.has(other.sectionId)) push(other);
    }

    // the teachers allotted to it have to be free as well
    const teaching = new Set<number>();
    for (const section of unit) {
      const span = this.spanPeriods(section, slot)!;
      for (const t of this.teachersOf(keyOf({ sectionId: section.id, session }))) {
        if (teaching.has(t)) return null; // cannot take two classes that meet together
        teaching.add(t);
        for (;;) {
          const problem = this.teacherProblem(t, slot.day, span, eject);
          if (!problem) break;
          if (problem.others.length === 0) return null;
          if (problem.why === WHY.teacherBusy) problem.others.forEach(push);
          else push(cheapest(problem.others)[0]);
        }
      }
    }

    for (const section of unit) {
      const mine = unit.filter((s) => this.staff.linked(s.id, section.id)).map((s) => s.id);
      if (mine.length === 0) continue; // teachers do not limit it
      for (const p of this.spanPeriods(section, slot)!) {
        const rivals = cheapest(
          (this.slotPlacements.get(`${slot.day}|${p}`) ?? []).filter(
            (o) => !eject.has(o) && this.staff.linked(o.sectionId, section.id)
          )
        );
        const enough = (without?: Placement) =>
          this.staff.enough(
            [...mine, ...rivals.filter((o) => o !== without && !eject.has(o)).map((o) => o.sectionId)],
            slot.day,
            p
          );
        while (!enough()) {
          const left = rivals.filter((o) => !eject.has(o));
          if (left.length === 0) return null;
          push(left.find((o) => enough(o)) ?? left[0]);
        }
      }
      const cap = this.staff.dayCap(section.id, slot.day);
      if (cap !== Infinity) {
        const same = unit.filter((s) => this.staff.sameTeachers(s.id, section.id)).length;
        if (same > cap) return null;
        const rivals = cheapest(this.staffDay(section, slot.day, eject));
        for (const o of rivals.slice(0, Math.max(0, rivals.length + same - cap))) push(o);
      }
      // break up a run that would be too long, cheapest class first
      const span = this.spanPeriods(section, slot)!;
      const lifted: Placement[] = [];
      const lift = (o: Placement) => {
        const s = this.sectionById.get(o.sectionId)!;
        this.addLoad(s, o.day, this.spanPeriods(s, o)!, -1);
        lifted.push(o);
      };
      eject.forEach((o) => o.day === slot.day && lift(o));
      let run = this.tooManyInRow(section, slot.day, span);
      while (run) {
        const { from, to } = run;
        const [o] = cheapest(
          this.staffDay(section, slot.day, eject).filter(
            (x) => x.period <= to && x.period + this.sectionById.get(x.sectionId)!.periodsPerSession > from
          )
        );
        if (!o) break;
        this.partners(o).forEach((q) => {
          if (!eject.has(q)) lift(q);
          eject.add(q);
        });
        run = this.tooManyInRow(section, slot.day, span);
      }
      lifted.forEach((o) => {
        const s = this.sectionById.get(o.sectionId)!;
        this.addLoad(s, o.day, this.spanPeriods(s, o)!, 1);
      });
      if (run) return null;
    }

    const rooms: string[] = [];
    for (const section of unit) {
      const span = this.spanPeriods(section, slot)!;
      let best: { room: string; extra: Placement[]; cost: number } | null = null;
      for (const room of this.roomsFor(section)) {
        if (rooms.includes(room) || span.some((p) => this.isClosed(room, slot.day, p))) continue;
        const extra = new Set<Placement>();
        for (const p of span) {
          const user = this.roomBusy.get(`${slot.day}|${p}|${room}`);
          if (user && !eject.has(user)) this.partners(user).forEach((q) => extra.add(q));
        }
        if ([...extra].some((p) => frozen.has(keyOf(p)))) continue;
        const c = [...extra].reduce((s, p) => s + cost(p), 0);
        if (!best || c < best.cost) best = { room, extra: [...extra], cost: c };
        if (extra.size === 0) break;
      }
      if (!best) return null;
      rooms.push(best.room);
      best.extra.forEach((p) => eject.add(p));
    }
    for (const p of eject) if (frozen.has(keyOf(p))) return null;
    return { rooms, eject: [...eject] };
  }

  place(section: Section, session: number, slot: Slot, room: string) {
    return this.putBack({ sectionId: section.id, session, day: slot.day, period: slot.period, room });
  }

  /** Put a removed class back where it was: the very same object, so references to it stay good. */
  putBack(pl: Placement): Placement {
    const section = this.sectionById.get(pl.sectionId)!;
    const span = this.spanPeriods(section, pl)!;
    this.addLoad(section, pl.day, span, 1);
    span.forEach((p) => {
      this.roomBusy.set(`${pl.day}|${p}|${pl.room}`, pl);
      const key = `${pl.day}|${p}`;
      const list = this.slotPlacements.get(key);
      if (list) list.push(pl);
      else this.slotPlacements.set(key, [pl]);
      const dk = `${this.dept(section)}|${pl.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 0) + 1);
    });
    const dc = `${section.id}|${pl.day}`;
    this.dayCount.set(dc, (this.dayCount.get(dc) ?? 0) + 1);
    this.placed.set(keyOf(pl), pl);
    this.placements.push(pl);
    for (const t of this.teachersOf(keyOf(pl))) {
      const list = this.teacherDays.get(`${t}|${pl.day}`);
      if (list) list.push(pl);
      else this.teacherDays.set(`${t}|${pl.day}`, [pl]);
    }
    return pl;
  }

  remove(pl: Placement) {
    const section = this.sectionById.get(pl.sectionId)!;
    const span = this.spanPeriods(section, { day: pl.day, period: pl.period })!;
    this.addLoad(section, pl.day, span, -1);
    span.forEach((p) => {
      const list = this.slotPlacements.get(`${pl.day}|${p}`) ?? [];
      const idx = list.indexOf(pl);
      if (idx >= 0) list.splice(idx, 1);
      const rk = `${pl.day}|${p}|${pl.room}`;
      if (this.roomBusy.get(rk) === pl) {
        // on a board with clashes, someone else may still be in there
        const left = list.find((o) => o.room === pl.room);
        if (left) this.roomBusy.set(rk, left);
        else this.roomBusy.delete(rk);
      }
      const dk = `${this.dept(section)}|${pl.day}|${p}`;
      this.deptCount.set(dk, (this.deptCount.get(dk) ?? 1) - 1);
    });
    const dc = `${pl.sectionId}|${pl.day}`;
    this.dayCount.set(dc, (this.dayCount.get(dc) ?? 1) - 1);
    if (this.placed.get(keyOf(pl)) === pl) this.placed.delete(keyOf(pl));
    this.placements.splice(this.placements.lastIndexOf(pl), 1);
    for (const t of this.teachersOf(keyOf(pl))) {
      const list = this.teacherDays.get(`${t}|${pl.day}`)!;
      list.splice(list.indexOf(pl), 1);
    }
  }

  /** Replace everything with an earlier arrangement. */
  restore(snapshot: Placement[]) {
    [...this.placements].forEach((pl) => this.remove(pl));
    snapshot.forEach((pl) => this.place(this.sectionById.get(pl.sectionId)!, pl.session, pl, pl.room));
  }
}

/* ---------- soft score (lower = better) ---------- */

// Keeps the score up to date as single classes move, so the polish step can try
// a great many moves. softScore() uses it too: there is only one definition.
export class Comfort {
  total = 0;
  private readonly dayIndex = new Map<string, number>();
  private readonly gridDays: number;
  private readonly breaks: SolveInput["breaks"];
  private readonly longGaps: boolean;
  private readonly info = new Map<string, { students: Student[]; semester: number; dept: string; span: number }>();
  private readonly sectionDay = new Map<string, number>(); // "section|day" → sessions
  private readonly deptDays = new Map<string, number[]>(); // dept → sessions per day
  private readonly away = new Map<string, Map<string, number>>(); // section → room → penalty

  constructor(input: SolveInput) {
    input.days.forEach((d, i) => this.dayIndex.set(d.day, i));
    this.gridDays = input.days.length;
    this.breaks = input.breaks;
    this.longGaps = input.avoidLongGaps;
    const students = typicalStudents(input.sections);
    input.sections.forEach((s) =>
      this.info.set(s.id, {
        students: students.get(s.id) ?? [],
        semester: s.semester,
        dept: normName(s.department),
        span: s.periodsPerSession,
      })
    );
    this.findHomes(input);
  }

  // A class that could sit in one of its department's home rooms should; and
  // nobody should fill another department's home room without need.
  private findHomes(input: SolveInput) {
    if (!input.rooms.some((r) => (r.homeDepartments ?? []).length > 0)) return;
    input.sections.forEach((s) => {
      const mine = input.rooms.filter((r) => isHomeRoom(r, s.department));
      const hasHome = mine.some(
        (r) =>
          r.capacity >= (s.size ?? 0) && (!s.roomType || normName(r.type) === normName(s.roomType))
      );
      const costs = new Map<string, number>();
      input.rooms.forEach((r) => {
        if (mine.includes(r)) return;
        const cost = (hasHome ? 1 : 0) + ((r.homeDepartments ?? []).length > 0 ? 1 : 0);
        if (cost > 0) costs.set(r.room, cost);
      });
      this.away.set(s.id, costs);
    });
  }

  add(p: Placement) {
    this.change(p, 1);
  }

  remove(p: Placement) {
    this.change(p, -1);
  }

  private change(p: Placement, by: 1 | -1) {
    const s = this.info.get(p.sectionId);
    if (!s) return;

    this.total += by * (this.away.get(p.sectionId)?.get(p.room) ?? 0);

    // same-day repeats (these only happen when the hard rule is off)
    const sk = `${p.sectionId}|${p.day}`;
    const n = this.sectionDay.get(sk) ?? 0;
    this.sectionDay.set(sk, n + by);
    this.total += 3 * (Math.max(0, n + by - 1) - Math.max(0, n - 1));

    // student gaps: idle periods between two classes of one student's day
    const rest = this.breaks[s.semester]?.[p.day] ?? [];
    for (const student of s.students) {
      const periods = (student.days[p.day] ??= []);
      const before = gapCost(periods, rest, this.longGaps);
      for (let k = 0; k < s.span; k++)
        periods[p.period + k] = (periods[p.period + k] ?? 0) + by;
      this.total += student.share * (gapCost(periods, rest, this.longGaps) - before);
    }

    // department imbalance across the working days
    const day = this.dayIndex.get(p.day);
    if (day === undefined) return;
    let counts = this.deptDays.get(s.dept);
    if (!counts) this.deptDays.set(s.dept, (counts = new Array(this.gridDays).fill(0)));
    const before = imbalance(counts);
    counts[day] += by;
    this.total += imbalance(counts) - before;
  }
}

/**
 * What the waits in a day cost. A free period costs 2 wherever it falls. With
 * `long` on, a wait of several periods in one go costs far more than the same
 * time in short pieces: 1 period costs 2, 2 cost 7, 3 cost 18, 5 cost 58. The
 * break is meant to be free, so it does not count, but nor does it end a wait.
 */
export function gapCost(periods: number[], rest: number[], long: boolean): number {
  let cost = 0;
  let wait = 0;
  let started = false;
  for (let p = 0; p < periods.length; p++) {
    if (periods[p]) {
      if (started && wait > 0) cost += 2 * wait + (long ? 3 * (wait - 1) ** 2 : 0);
      started = true;
      wait = 0;
    } else if (!rest.includes(p)) wait++;
  }
  return cost;
}

// One way through the choices a major offers, with that student's own day.
// share: the weight of this student among the typical ones of their major.
type Student = { days: Record<string, number[]>; share: number };
const MOST_STUDENTS = 12; // per major

/**
 * The students each section matters to. Two students of one major can have
 * different days: a free period filled by someone else's Minor is still a gap.
 * So every major is followed through a few typical students, who between them
 * take every option at least once (up to MOST_STUDENTS).
 */
export function typicalStudents(sections: Section[]): Map<string, Student[]> {
  // major → component → option → paper → its sections (several when the
  // group had to be split into parts)
  type Tree = Map<string, Map<string, Map<string, string[]>>>;
  const majors = new Map<string, Tree>();
  const child = <V,>(m: Map<string, V>, k: string, make: () => V): V => {
    let v = m.get(k);
    if (v === undefined) m.set(k, (v = make()));
    return v;
  };
  sections.forEach((s) =>
    s.claims.forEach((c) => {
      const major = child(majors, `${c.semester}|${normName(c.major)}`, () => new Map() as Tree);
      const options = child(major, normName(c.component), () => new Map());
      const papers = child(options, normName(c.option), () => new Map<string, string[]>());
      child(papers, normName(s.paper), () => [] as string[]).push(s.id);
    })
  );
  const out = new Map<string, Student[]>();
  majors.forEach((components) => {
    const ways = [...components.values()].map((options) => {
      const parts = Math.max(...[...options.values()].flatMap((o) => [...o.values()].map((x) => x.length)));
      return options.size * parts;
    });
    const count = Math.min(MOST_STUDENTS, Math.max(1, ...ways));
    for (let i = 0; i < count; i++) {
      const student: Student = { days: {}, share: 1 / count };
      const attends = new Set<string>();
      components.forEach((options) => {
        const list = [...options.values()];
        list[i % list.length].forEach((ids) =>
          attends.add(ids[Math.floor(i / list.length) % ids.length])
        );
      });
      attends.forEach((id) => child(out, id, () => []).push(student));
    }
  });
  return out;
}

function imbalance(counts: number[]): number {
  const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
  return counts.reduce((s, c) => s + Math.abs(c - mean), 0);
}

export function softScore(input: SolveInput, placements: Placement[]): number {
  const comfort = new Comfort(input);
  placements.forEach((p) => comfort.add(p));
  return Math.round(comfort.total);
}

/* ---------- verification (reused by the editor for live checks) ---------- */

/** Every broken rule on the board, in plain language. */
export const verify = (input: SolveInput, placements: Placement[]): string[] =>
  findClashes(input, placements).map((c) => c.text);

export function findClashes(input: SolveInput, placements: Placement[]): Clash[] {
  const violations: Clash[] = [];
  const add = (kind: ClashKind, text: string, ...classes: Placement[]) =>
    violations.push({ kind, text, keys: [...new Set(classes.map(keyOf))] });
  const clash = buildClashSets(input.sections);
  const state = new State(input, clash);
  const seen = new Set<string>();
  placements.forEach((pl) => {
    const section = state.sectionById.get(pl.sectionId);
    if (!section) {
      add("time", `Unknown section "${pl.sectionId}".`);
      return;
    }
    if (seen.has(keyOf(pl))) {
      add("time", `${section.label}: weekly class ${pl.session + 1} appears twice.`);
      return;
    }
    seen.add(keyOf(pl));
    state
      .problems(section, { day: pl.day, period: pl.period }, pl.session)
      .forEach(({ kind, why, others }) =>
        add(kind, `${section.label} @ ${pl.day} P${pl.period}: ${why}.`, pl, ...others)
      );
    const span = state.spanPeriods(section, { day: pl.day, period: pl.period });
    if (!span) return; // off the grid, so it takes nobody's place
    // now hold the placement to ITS room
    const at = `${pl.day} P${pl.period}`;
    const roomRow = input.rooms.find((r) => r.room === pl.room);
    if (!roomRow) {
      add("room", `${section.label} @ ${at}: room “${pl.room}” no longer exists.`, pl);
    } else if (
      section.roomType &&
      normName(roomRow.type) !== normName(section.roomType)
    ) {
      add("room", `${section.label} @ ${at}: needs a ${section.roomType} but is in “${pl.room}” (${roomRow.type}).`, pl);
    } else if ((section.size ?? 0) > roomRow.capacity) {
      add("room", `${section.label} @ ${at}: ${section.size} students in “${pl.room}” which seats ${roomRow.capacity}.`, pl);
    } else if (!roomOpenTo(roomRow, section.department)) {
      add("room", `${section.label} @ ${at}: room “${pl.room}” is only for ${roomRow.homeDepartments!.join(", ")}.`, pl);
    } else if (span.some((p) => state.isClosed(pl.room, pl.day, p))) {
      add("room", `${section.label} @ ${at}: room “${pl.room}” is not available then.`, pl);
    } else {
      const busyAt = span.find((p) => state.roomBusy.has(`${pl.day}|${p}|${pl.room}`));
      if (busyAt !== undefined) {
        const other = state.roomBusy.get(`${pl.day}|${busyAt}|${pl.room}`)!;
        const { label } = state.sectionById.get(other.sectionId)!;
        add("room", `${section.label} @ ${at}: room “${pl.room}” is already taken by ${label}.`, pl, other);
      }
    }
    state.place(section, pl.session, { day: pl.day, period: pl.period }, pl.room);
  });

  // classes that are meant to run together, but do not
  const checked = new Set<string>();
  placements.forEach((pl) => {
    const section = state.sectionById.get(pl.sectionId);
    if (!section || !section.together || checked.has(`${section.together}#${pl.session}`)) return;
    checked.add(`${section.together}#${pl.session}`);
    const all = placements.filter(
      (p) => p.session === pl.session && state.sectionById.get(p.sectionId)?.together === section.together
    );
    const apart = all.find((p) => p.day !== pl.day || p.period !== pl.period);
    if (apart)
      add(
        "time",
        `${section.label} @ ${pl.day} P${pl.period}: should meet at the same time as ${state.sectionById.get(apart.sectionId)!.label}, which is at ${apart.day} P${apart.period}.`,
        pl,
        apart
      );
  });
  return violations;
}

/* ---------- editor helpers (Stage 6) ---------- */

// Fill a state with existing placements, skipping the sessions being moved
// (and silently skipping anything that no longer fits the grid at all).
function occupy(state: State, placements: Placement[], moving: Section[], session: number) {
  for (const pl of placements) {
    if (pl.session === session && moving.some((m) => m.id === pl.sectionId)) continue;
    const s = state.sectionById.get(pl.sectionId);
    if (!s) continue;
    if (!state.spanPeriods(s, { day: pl.day, period: pl.period })) continue;
    state.place(s, pl.session, { day: pl.day, period: pl.period }, pl.room);
  }
}

export type MoveCheck =
  // moves: the class itself first, then any that must run at the same time
  | { ok: true; room: string; moves: Placement[] }
  | { ok: false; reason: string };

/**
 * Can this session live at (day, period), given every other placement?
 * On success returns the room it would use; on failure, a plain-language
 * explanation naming the classes or limits in the way.
 */
export function tryMove(
  input: SolveInput,
  placements: Placement[],
  moving: Session,
  target: Slot
): MoveCheck {
  const state = new State(input, buildClashSets(input.sections));
  const section = state.sectionById.get(moving.sectionId);
  if (!section) return { ok: false, reason: "this class no longer exists in the current plan" };
  occupy(state, placements, state.unit(section), moving.session);
  return checkMove(state, section, moving.session, target);
}

/** tryMove for every teaching slot of the week, keyed "day|period". */
export function moveTargets(
  input: SolveInput,
  placements: Placement[],
  moving: Session
): Map<string, MoveCheck> {
  const state = new State(input, buildClashSets(input.sections));
  const section = state.sectionById.get(moving.sectionId);
  const out = new Map<string, MoveCheck>();
  if (!section) return out;
  occupy(state, placements, state.unit(section), moving.session);
  state.slots.forEach((slot) =>
    out.set(`${slot.day}|${slot.period}`, checkMove(state, section, moving.session, slot))
  );
  return out;
}

function checkMove(state: State, wanted: Section, session: number, target: Slot): MoveCheck {
  const { clash } = state;
  const unit = state.unit(wanted);
  const fit = state.fit(unit, target, session);
  if ("rooms" in fit) {
    const moves = unit
      .map((s, i) => ({ sectionId: s.id, session, ...target, room: fit.rooms[i] }))
      .sort((a, b) => Number(b.sectionId === wanted.id) - Number(a.sectionId === wanted.id));
    return { ok: true, room: moves[0].room, moves };
  }
  const why = explain(state, clash, fit, session, target);
  return {
    ok: false,
    reason: fit.section === wanted ? why : `“${fit.section.label}” must meet at the same time, and ${why}`,
  };
}

/** Turn the solver's terse reason into a specific, named explanation. */
function explain(
  state: State,
  clash: Map<string, Set<string>>,
  fit: Failure,
  session: number,
  target: Slot
): string {
  const { section } = fit;

  const span = state.spanPeriods(section, target);
  const at = `${target.day} P${target.period}`;

  if (fit.reason === WHY.fixed) {
    const { day, period } = section.fixed![session];
    return `the Papers table fixes this class to ${day} P${period}`;
  }
  if (!span) {
    if (section.periodsPerSession > 1)
      return `a ${section.periodsPerSession}-period class starting at ${at} would run past the end of the day or into a break`;
    return state.onBreak(section.semester, target.day, target.period)
      ? `${at} is the break for Semester ${section.semester}`
      : `${at} is not a teaching period on ${target.day}`;
  }
  switch (fit.reason) {
    case WHY.itself:
      return `another weekly class of “${section.label}” is already at ${at} — the same students attend both`;
    case WHY.sameDay:
      return `this class already meets on ${target.day}, and the one-session-per-day rule is switched on (Settings)`;
    case WHY.students: {
      const blockers = new Set<string>();
      for (const p of span)
        for (const { sectionId } of state.slotPlacements.get(`${target.day}|${p}`) ?? [])
          if (clash.get(section.id)?.has(sectionId))
            blockers.add(state.sectionById.get(sectionId)?.label ?? sectionId);
      return `the same students are already in “${[...blockers].join("”, “")}” at ${at}`;
    }
    case WHY.dayLimit:
      return `the teachers who can take it already have all the classes they may teach on ${target.day}`;
    case WHY.inRow:
      return `the teachers who can take it would have too many classes in a row on ${target.day}`;
    case WHY.teacherAway:
    case WHY.teacherBusy:
    case WHY.teacherDay:
    case WHY.teacherRow:
      return (
        state
          .problems(section, target, session)
          .filter((p) => p.kind === "teacher")
          .map((p) => p.why)
          .join(", and ") || fit.reason
      );
    case WHY.staff: {
      const present = Math.min(...span.map((p) => state.staff.available(section.id, target.day, p)));
      return present === 0
        ? `no ${section.department} teacher is available at ${at}`
        : `every ${section.department} teacher is already teaching at ${at} (only ${present} available then)`;
    }
    default:
      return `no free ${section.roomType ? section.roomType.toLowerCase() + " " : ""}room with ${
        section.size ?? "enough"
      } seats at ${at}`;
  }
}

/** Rooms this placed session could switch to, right where it is. */
export function roomChoicesAt(
  input: SolveInput,
  placements: Placement[],
  moving: Placement
): string[] {
  const clash = buildClashSets(input.sections);
  const state = new State(input, clash);
  const section = state.sectionById.get(moving.sectionId);
  if (!section) return [];
  occupy(state, placements, [section], moving.session);
  const span = state.spanPeriods(section, { day: moving.day, period: moving.period });
  if (!span) return [];
  return state
    .roomsFor(section)
    .filter((room) => span.every((p) => state.roomFree(room, moving.day, p)))
    .sort();
}

/* ---------- the solve loop ---------- */

export type SolveOptions = {
  restarts?: number;
  seed?: number;
  /** Sessions to keep exactly where they are (locked in the editor). */
  fixed?: Placement[];
};

type Attempt = {
  placements: Placement[];
  unplaced: Unplaced[];
  soft: number;
  frozen: Set<string>; // sessions that must not move
};

const better = (a: Attempt, b: Attempt | null) =>
  !b ||
  a.unplaced.length < b.unplaced.length ||
  (a.unplaced.length === b.unplaced.length && a.soft < b.soft);

function runAttempt(input: SolveInput, seed: number, fixed: Placement[]): Attempt {
  const clash = buildClashSets(input.sections);
  const rnd = mulberry32(seed);
  const state = new State(input, clash);

  const unitOf = (id: string) => state.unit(state.sectionById.get(id)!);
  const keys = (unit: Section[], session: number) => unit.map((s) => keyOf({ sectionId: s.id, session }));

  // locked sessions first; one that no longer fits the data is solved afresh
  const locked = new Set<string>();
  const wanted = new Map(
    fixed.flatMap((pl) => {
      const section = state.sectionById.get(pl.sectionId);
      return section && pl.session < section.sessionsPerWeek ? [[keyOf(pl), pl] as const] : [];
    })
  );
  wanted.forEach((pl) => {
    if (locked.has(keyOf(pl))) return; // came along with its partner
    const unit = unitOf(pl.sectionId);
    const rooms = new Map(
      unit.flatMap((s) => {
        const own = wanted.get(keyOf({ sectionId: s.id, session: pl.session }));
        return own ? [[s.id, own.room] as const] : [];
      })
    );
    const fit = state.fit(unit, pl, pl.session, rooms);
    if (!("rooms" in fit)) return;
    state.placeUnit(unit, pl.session, pl, fit.rooms);
    keys(unit, pl.session).forEach((k) => locked.add(k));
  });

  /* --- greedy: fixed times, then most clash-entangled first --- */
  const weight = (s: Section) =>
    (clash.get(s.id)?.size ?? 0) * s.sessionsPerWeek * s.periodsPerSession + (s.size ?? 0) / 40;
  const order = input.sections
    .filter((s) => state.unit(s)[0] === s) // one entry per unit
    .map((s) => ({ s, w: state.unit(s).reduce((sum, x) => sum + weight(x), 0) + rnd() }))
    .sort((a, b) => b.w - a.w)
    .flatMap(({ s }) => Array.from({ length: s.sessionsPerWeek }, (_, session) => ({ s, session })));
  const isFixed = (x: { s: Section; session: number }) => !!state.fixedSlot(state.unit(x.s), x.session);
  const queue = [...order.filter(isFixed), ...order.filter((x) => !isFixed(x))];

  // neither locks nor fixed times may be displaced or polished away
  const frozen = new Set(locked);
  queue.filter(isFixed).forEach((x) => keys(state.unit(x.s), x.session).forEach((k) => frozen.add(k)));

  let missing: Session[] = []; // the first section of each unit stands for all of it
  for (const { s: section, session } of queue) {
    if (locked.has(keyOf({ sectionId: section.id, session }))) continue;
    const unit = state.unit(section);
    let chosen: { slot: Slot; rooms: string[]; score: number } | null = null;
    for (const slot of state.slots) {
      const fit = state.fit(unit, slot, session);
      if ("reason" in fit) continue;
      // prefer new days (spread), lighter dept slots, mild randomness
      const already = state.dayCount.get(`${section.id}|${slot.day}`) ?? 0;
      const deptLoad = state.deptCount.get(`${state.dept(section)}|${slot.day}|${slot.period}`) ?? 0;
      const score = (already === 0 ? 10 : 0) - deptLoad + rnd() * 2;
      if (!chosen || score > chosen.score) chosen = { slot, rooms: fit.rooms, score };
    }
    if (chosen) state.placeUnit(unit, session, chosen.slot, chosen.rooms);
    else missing.push({ sectionId: section.id, session });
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
    const unit = unitOf(m.sectionId);
    let pick: { slot: Slot; rooms: string[]; eject: Placement[]; cost: number } | null = null;
    for (const slot of state.slots) {
      const b = state.blockers(unit, slot, m.session, frozen, cost);
      if (!b) continue;
      const c = b.eject.reduce((s, p) => s + cost(p), 0) + rnd() * 0.5;
      if (!pick || c < pick.cost) pick = { slot, rooms: b.rooms, eject: b.eject, cost: c };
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
      if (unitOf(p.sectionId)[0].id === p.sectionId)
        missing.push({ sectionId: p.sectionId, session: p.session });
    });
    state.placeUnit(unit, m.session, pick.slot, pick.rooms);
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
    .flatMap((m) => unitOf(m.sectionId).map((s) => ({ sectionId: s.id, session: m.session })))
    .sort((a, b) => a.sectionId.localeCompare(b.sectionId) || a.session - b.session)
    .map((m) => {
      const reasons: Record<string, number> = {};
      const unit = unitOf(m.sectionId);
      const fixedSlot = state.fixedSlot(unit, m.session);
      for (const slot of fixedSlot ? [fixedSlot] : state.slots) {
        const fit = state.fit(unit, slot, m.session);
        if ("reason" in fit) reasons[fit.reason] = (reasons[fit.reason] ?? 0) + 1;
      }
      return { ...m, reasons };
    });

  return {
    placements: [...state.placements],
    unplaced,
    soft: softScore(input, state.placements),
    frozen,
  };
}

/* ---------- polish ---------- */

// Trial moves are counted, not timed, so a given seed always gives the same
// timetable on any computer.
const TRIALS_PER_CLASS = 20; // in one round
const MAX_ROUNDS = 25;
const SAME_TIME = 0.15; // share of trials that only look for a better room
const WORTHWHILE = 0.02; // stop once a round improves the score by less

/** Hill-climb: random re-placements that do not worsen the soft score. */
function* polish(input: SolveInput, start: Attempt, seed: number): Generator<number, Attempt> {
  const state = new State(input, buildClashSets(input.sections));
  state.restore(start.placements);
  const comfort = new Comfort(input);
  state.placements.forEach((p) => comfort.add(p));
  const rnd = mulberry32(seed);
  const trials = state.placements.length * TRIALS_PER_CLASS;

  for (let round = 0; round < MAX_ROUNDS && trials > 0; round++) {
    yield round;
    const before = comfort.total;
    for (let i = 0; i < trials; i++) {
      const pl = state.placements[Math.floor(rnd() * state.placements.length)];
      const old = state.partners(pl);
      if (old.some((p) => start.frozen.has(keyOf(p)))) continue;
      // now and then try for a better room at the same time
      const stay = state.hasHomes && rnd() < SAME_TIME;
      const alt = stay ? pl : state.slots[Math.floor(rnd() * state.slots.length)];
      if (!stay && alt.day === pl.day && alt.period === pl.period) continue;
      const unit = state.unit(state.sectionById.get(pl.sectionId)!);
      const score = comfort.total;
      const putBack = () =>
        old.map((p) => state.place(state.sectionById.get(p.sectionId)!, p.session, p, p.room));
      old.forEach((p) => state.remove(p));
      const fit = state.fit(unit, alt, pl.session);
      if ("reason" in fit) {
        putBack();
        continue;
      }
      old.forEach((p) => comfort.remove(p));
      const moved = state.placeUnit(unit, pl.session, alt, fit.rooms);
      moved.forEach((p) => comfort.add(p));
      if (comfort.total <= score + 1e-9) continue;
      moved.forEach((p) => {
        comfort.remove(p);
        state.remove(p);
      });
      putBack().forEach((p) => comfort.add(p));
    }
    if (before - comfort.total < before * WORTHWHILE || comfort.total < 0.5) break;
  }
  return { ...start, placements: [...state.placements], soft: softScore(input, state.placements) };
}

// Extra classes come second: the timetable is made without them, and then they
// go wherever there is still room, so they never cost a regular class its place.
function* attempts(input: SolveInput, opts?: SolveOptions): Generator<string, SolveResult> {
  const extras = new Set(input.sections.filter((s) => s.extra).map((s) => s.id));
  if (extras.size === 0) return yield* search(input, opts);
  const regular = yield* search({ ...input, sections: input.sections.filter((s) => !s.extra) }, opts);
  const locked = (opts?.fixed ?? []).filter((p) => extras.has(p.sectionId));
  const all = yield* search(input, { ...opts, fixed: [...regular.placements, ...locked] });
  return {
    ...all,
    restartsUsed: regular.restartsUsed + all.restartsUsed,
    elapsedMs: regular.elapsedMs + all.elapsedMs,
  };
}

function* search(input: SolveInput, opts?: SolveOptions): Generator<string, SolveResult> {
  const started = Date.now();
  const restarts = opts?.restarts ?? 4;
  const seed = opts?.seed ?? 12345;
  let best: Attempt | null = null;
  let used = 0;
  while (used < restarts) {
    yield `Solving… attempt ${used + 1}`;
    const a = runAttempt(input, seed + used * 7919, opts?.fixed ?? []);
    used++;
    if (better(a, best)) best = a;
    if (best!.unplaced.length === 0 && used >= 2) break; // everything fits
  }
  // Fitting everything in is only half the job: now make the week comfortable.
  if (best) {
    const run = polish(input, best, seed);
    let step = run.next();
    while (!step.done) {
      yield `Reducing gaps… round ${step.value + 1}`;
      step = run.next();
    }
    best = step.value;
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

/** Same result as solve(), but lets the page repaint and show progress. */
export async function solveInSteps(
  input: SolveInput,
  opts: SolveOptions,
  onProgress: (message: string) => void
): Promise<SolveResult> {
  const run = attempts(input, opts);
  let step = run.next();
  while (!step.done) {
    onProgress(step.value);
    await new Promise((r) => setTimeout(r, 20));
    step = run.next();
  }
  return step.value;
}
