/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

import { BoardView } from "@/lib/client/boardView";
import { Orientation, OrientationToggle } from "./TimetableGrid";

const VIEWS: { key: BoardView; label: string }[] = [
  { key: "cohort", label: "Students" },
  { key: "department", label: "Department" },
  { key: "room", label: "Room" },
  { key: "all", label: "Whole college" },
];

export default function ViewPicker({
  view,
  onView,
  entity,
  entities,
  onEntity,
  orientation,
  onOrientation,
}: {
  view: BoardView;
  onView: (v: BoardView) => void;
  entity: string;
  entities: string[];
  onEntity: (e: string) => void;
  orientation: Orientation;
  onOrientation: (o: Orientation) => void;
}) {
  const at = entities.indexOf(entity);
  const arrow =
    "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex overflow-hidden rounded-lg border border-slate-300">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            onClick={() => onView(v.key)}
            aria-pressed={view === v.key}
            className={`px-3 py-1.5 text-sm font-medium ${
              view === v.key ? "bg-indigo-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {v.label}
          </button>
        ))}
      </span>
      {view !== "all" && (
        <span className="flex items-center gap-1">
          <button aria-label="Previous" className={arrow} disabled={at <= 0} onClick={() => onEntity(entities[at - 1])}>
            ‹
          </button>
          <select
            aria-label={`Which ${view}`}
            value={entity}
            onChange={(e) => onEntity(e.target.value)}
            className="max-w-64 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
          >
            {entities.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
          <button
            aria-label="Next"
            className={arrow}
            disabled={at < 0 || at >= entities.length - 1}
            onClick={() => onEntity(entities[at + 1])}
          >
            ›
          </button>
        </span>
      )}
      <OrientationToggle value={orientation} onChange={onOrientation} />
    </div>
  );
}
