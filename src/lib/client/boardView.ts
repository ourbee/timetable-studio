/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Which classes belong to the view being looked at, and what each one says.
// Shared by the Generate and Edit pages.

import { gridFor } from "@/lib/model/breaks";
import { TimeGrid, normName } from "@/lib/model/types";
import type { Placement, Section } from "@/lib/solver/types";

export type BoardView = "cohort" | "department" | "room" | "all";

const cohortName = (c: { semester: number; major: string }) => `Sem ${c.semester} · ${c.major}`;

/** The grid to draw: a semester's own break shows only on its students' pages. */
export function gridForView(grid: TimeGrid, view: BoardView, entity: string): TimeGrid {
  const semester = view === "cohort" ? /^Sem (\d+) /.exec(entity)?.[1] : undefined;
  return gridFor(grid, semester ? Number(semester) : null);
}

export function entitiesOf(view: BoardView, sections: Section[], placements: Placement[]): string[] {
  const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  if (view === "all") return [];
  if (view === "room") return [...new Set(placements.map((p) => p.room))].sort(byNumber);
  if (view === "department") return [...new Set(sections.map((s) => s.department))].sort(byNumber);
  const names = new Map<string, string>();
  sections.forEach((s) =>
    s.claims.forEach((c) => {
      const key = `${c.semester}|${normName(c.major)}`;
      if (!names.has(key)) names.set(key, cohortName(c));
    })
  );
  return [...names.values()].sort(byNumber);
}

/** The chip's two lines, or null when the class is not part of this view. */
export function chipFor(
  view: BoardView,
  entity: string,
  s: Section,
  p: Placement
): { title: string; detail: string } | null {
  switch (view) {
    case "all":
      return { title: s.label, detail: `${p.room} · ${s.department}` };
    case "room":
      return p.room === entity ? { title: s.label, detail: s.department } : null;
    case "department":
      return s.department === entity ? { title: s.label, detail: p.room } : null;
    case "cohort": {
      const mine = s.claims.filter((c) => normName(cohortName(c)) === normName(entity));
      if (mine.length === 0) return null;
      const why = [...new Set(mine.map((c) => `${c.component}: ${c.option}`))].join(", ");
      return { title: s.label, detail: `${p.room} · ${why}` };
    }
  }
}
