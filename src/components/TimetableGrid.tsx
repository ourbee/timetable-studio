/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// The one timetable table used everywhere (Generate, Editor, Assign).
// Renders any per-cell items over the configured week grid, in either
// orientation: days across the top (periods as rows) or days down the
// side (periods as columns).

import { Fragment, type ReactNode } from "react";
import { periodTime, shortBreakAfter } from "@/lib/model/times";
import { TimeGrid } from "@/lib/model/types";

export type Orientation = "days-across" | "days-down";

export function OrientationToggle({
  value,
  onChange,
}: {
  value: Orientation;
  onChange: (o: Orientation) => void;
}) {
  const options: { key: Orientation; label: string }[] = [
    { key: "days-across", label: "Days across ▤" },
    { key: "days-down", label: "Days down ▥" },
  ];
  return (
    <span className="inline-flex overflow-hidden rounded-lg border border-slate-300">
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          title={
            o.key === "days-across"
              ? "Days as columns, periods as rows"
              : "Days as rows, periods as columns"
          }
          className={`px-3 py-1.5 text-sm font-medium ${
            value === o.key
              ? "bg-indigo-600 text-white"
              : "bg-white text-slate-600 hover:bg-slate-100"
          }`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

type Props<T> = {
  grid: TimeGrid;
  orientation: Orientation;
  /** items per cell, keyed "DayName|periodNumber" */
  items: Map<string, T[]>;
  renderItem: (item: T, day: string, period: number) => ReactNode;
  /** called when a teaching cell (not a break, not beyond the day) is clicked */
  onCellClick?: (day: string, period: number) => void;
  /** extra classes for a teaching cell (e.g. highlight a move target) */
  cellClass?: (day: string, period: number) => string;
  /** tooltip for a teaching cell (e.g. why a class cannot go there) */
  cellTitle?: (day: string, period: number) => string | undefined;
};

export default function TimetableGrid<T>({
  grid,
  orientation,
  items,
  renderItem,
  onCellClick,
  cellClass,
  cellTitle,
}: Props<T>) {
  const days = grid.days.filter((d) => d.enabled);
  const maxPeriods = Math.max(0, ...days.map((d) => d.periods));
  const periods = Array.from({ length: maxPeriods }, (_, i) => i + 1);

  const clock = (p: number) => {
    const time = periodTime(grid, p);
    return time && <span className="block whitespace-nowrap text-[10px] font-normal text-slate-500">{time}</span>;
  };
  const pauseAfter = (p: number) => (p < maxPeriods ? shortBreakAfter(grid, p) : null);
  const pauseCls = "border border-slate-200 bg-amber-50/60 px-1 py-0.5 text-center text-[10px] text-amber-700";

  const headCls =
    "border border-slate-200 bg-slate-50 px-2 py-1.5 text-slate-700";
  const stubCls =
    "border border-slate-200 bg-slate-50 px-2 py-1.5 text-left font-semibold text-slate-500";

  function cell(day: (typeof days)[number], period: number) {
    const isBreak = day.breakPeriods.includes(period);
    const beyond = period > day.periods;
    const list = items.get(`${day.name}|${period}`) ?? [];
    const clickable = !isBreak && !beyond && !!onCellClick;
    return (
      <td
        key={`${day.name}|${period}`}
        onClick={clickable ? () => onCellClick!(day.name, period) : undefined}
        title={clickable ? cellTitle?.(day.name, period) : undefined}
        className={`border border-slate-200 px-1.5 py-1.5 align-top ${
          beyond
            ? "bg-slate-100"
            : isBreak
              ? "bg-amber-50 text-center text-amber-700"
              : (cellClass?.(day.name, period) ?? "")
        } ${clickable ? "cursor-pointer" : ""}`}
      >
        {isBreak && "Break"}
        {/* a class made before the break was set must stay visible */}
        {!beyond &&
          list.map((t, j) => <span key={j}>{renderItem(t, day.name, period)}</span>)}
      </td>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        {orientation === "days-across" ? (
          <>
            <thead>
              <tr>
                <th className={stubCls}>Period</th>
                {days.map((d) => (
                  <th key={d.name} className={headCls}>
                    {d.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <Fragment key={p}>
                  <tr>
                    <td className={stubCls}>
                      P{p}
                      {clock(p)}
                    </td>
                    {days.map((d) => cell(d, p))}
                  </tr>
                  {pauseAfter(p) && (
                    <tr>
                      <td colSpan={days.length + 1} className={pauseCls}>
                        Short break · {pauseAfter(p)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </>
        ) : (
          <>
            <thead>
              <tr>
                <th className={stubCls}>Day</th>
                {periods.map((p) => (
                  <Fragment key={p}>
                    <th className={headCls}>
                      P{p}
                      {clock(p)}
                    </th>
                    {pauseAfter(p) && (
                      <th className={pauseCls}>
                        Break
                        <span className="block font-normal">{pauseAfter(p)}</span>
                      </th>
                    )}
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.name}>
                  <td className={stubCls}>{d.name}</td>
                  {periods.map((p) => (
                    <Fragment key={p}>
                      {cell(d, p)}
                      {pauseAfter(p) && <td className={pauseCls} />}
                    </Fragment>
                  ))}
                </tr>
              ))}
            </tbody>
          </>
        )}
      </table>
    </div>
  );
}
