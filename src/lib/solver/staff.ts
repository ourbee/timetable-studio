/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Are there enough teachers for the classes of one period? With every teacher
// in one department that is a simple count. Once some teach in several, take
// only certain papers, or are away at certain times, each class needs a
// DIFFERENT teacher who can take it, so the classes and teachers are matched up.

import { SolveInput } from "./types";

export class Staff {
  private readonly input: SolveInput;
  private readonly pool = new Map<string, number>(); // section → pool of linked teachers
  private readonly key = new Map<string, string>(); // section → who can take it, as text
  private readonly mixed = new Set<number>(); // pools whose classes differ in who can take them
  private readonly count = new Map<string, number>(); // "key|day|period" → teachers free
  private readonly lengths = new Map<string, number[]>();
  private readonly rows = new Map<string, number>(); // "key|day|from|length" → most classes
  private readonly caps = new Map<string, number>(); // "key|day" → most classes that day

  constructor(input: SolveInput) {
    this.input = input;
    // teachers who can take the same class belong to one pool
    const parent = input.staff.teachers.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    Object.values(input.staff.eligible).forEach((who) =>
      who.forEach((t) => (parent[root(t)] = root(who[0])))
    );
    const keyOfPool = new Map<number, string>();
    Object.entries(input.staff.eligible).forEach(([id, who]) => {
      const key = who.join(",");
      this.key.set(id, key);
      const pool = who.length > 0 ? root(who[0]) : -1;
      this.pool.set(id, pool);
      if ((keyOfPool.get(pool) ?? key) !== key) this.mixed.add(pool);
      keyOfPool.set(pool, key);
    });
  }

  /** Do these two sections compete for the same teachers? */
  linked(a: string, b: string): boolean {
    const pool = this.pool.get(a);
    return pool !== undefined && pool === this.pool.get(b);
  }

  /** Sections with the same key can be taken by exactly the same teachers. */
  keyOf(section: string): string | undefined {
    return this.key.get(section);
  }

  sameTeachers(a: string, b: string): boolean {
    return this.key.has(a) && this.key.get(a) === this.key.get(b);
  }

  private free(teacher: number, day: string, period: number): boolean {
    return !this.input.staff.teachers[teacher].away.has(`${day}|${period}`);
  }

  /** Teachers who could take this section then; Infinity when the data does not say. */
  available(section: string, day: string, period: number): number {
    const key = this.key.get(section);
    if (key === undefined) return Infinity;
    const at = `${key}|${day}|${period}`;
    let n = this.count.get(at);
    if (n === undefined) {
      n = this.input.staff.eligible[section].filter((t) => this.free(t, day, period)).length;
      this.count.set(at, n);
    }
    return n;
  }

  /** Most classes the section's teachers may take between them on one day. */
  dayCap(section: string, day: string): number {
    const key = this.key.get(section);
    if (key === undefined) return Infinity;
    let n = this.caps.get(`${key}|${day}`);
    if (n === undefined) {
      const periods = this.input.days.find((d) => d.day === day)?.periods ?? [];
      n = this.input.staff.eligible[section].reduce((sum, t) => {
        const free = periods.filter((p) => this.free(t, day, p)).length;
        const { maxPerDay } = this.input.staff.teachers[t];
        if (free === 0) return sum;
        return sum + (maxPerDay > 0 ? Math.min(maxPerDay, free) : Infinity);
      }, 0);
      this.caps.set(`${key}|${day}`, n);
    }
    return n;
  }

  /** Stretches worth checking for too many classes in a row, in periods. */
  stretches(section: string): number[] {
    const key = this.key.get(section);
    if (key === undefined) return [];
    let list = this.lengths.get(key);
    if (!list)
      this.lengths.set(
        key,
        (list = [
          ...new Set(this.input.staff.eligible[section].map((t) => this.input.staff.teachers[t].maxInRow + 1)),
        ].filter((n) => n !== Infinity))
      );
    return list;
  }

  /**
   * Most classes the section's teachers can take between them in a stretch of
   * periods without anyone exceeding their limit of classes in a row. With one
   * teacher this is the limit itself; with several it rules out only what they
   * could not share out, and the Teachers page checks each person.
   */
  rowCap(section: string, day: string, from: number, length: number): number {
    const at = `${this.key.get(section)}|${day}|${from}|${length}`;
    let n = this.rows.get(at);
    if (n === undefined) {
      n = this.input.staff.eligible[section].reduce((sum, t) => {
        const { maxInRow } = this.input.staff.teachers[t];
        let most = 0;
        let run = 0;
        for (let p = from; p < from + length; p++) {
          // a teacher at the limit, or away, sits this period out
          run = this.free(t, day, p) && run < maxInRow ? run + 1 : 0;
          if (run > 0) most++;
        }
        return sum + most;
      }, 0);
      this.rows.set(at, n);
    }
    return n;
  }

  /** Can these sections, all linked to each other, run in the same period? */
  enough(sections: string[], day: string, period: number): boolean {
    if (sections.length === 0) return true;
    const pool = this.pool.get(sections[0]);
    if (pool === undefined) return true;
    if (!this.mixed.has(pool)) return sections.length <= this.available(sections[0], day, period);
    const holds = new Map<number, string>(); // teacher → section
    const give = (section: string, tried: Set<number>): boolean => {
      for (const t of this.input.staff.eligible[section]) {
        if (tried.has(t) || !this.free(t, day, period)) continue;
        tried.add(t);
        const other = holds.get(t);
        if (other === undefined || give(other, tried)) {
          holds.set(t, section);
          return true;
        }
      }
      return false;
    };
    return sections.every((s) => give(s, new Set()));
  }
}
