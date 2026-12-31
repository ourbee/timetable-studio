/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

import type { ReactNode } from "react";
import type { Sort } from "@/lib/client/sort";

/** A column heading that sorts its table when clicked. */
export function SortTh({
  by,
  sort,
  onSort,
  className,
  children,
}: {
  by: string;
  sort: Sort;
  onSort: (by: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const on = sort?.by === by;
  return (
    <th
      className={className}
      aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(by)}
        title={on ? (sort.desc ? "Back to the original order" : "Sort the other way") : "Sort by this column"}
        className="group cursor-pointer rounded text-inherit [text-align:inherit] hover:text-indigo-700"
      >
        {children}
        <span
          aria-hidden
          className={`text-xs ${
            on ? "text-indigo-700" : "text-slate-300 group-hover:text-indigo-500"
          }`}
        >
          {"\u00a0" /* keeps the arrow on the line of the last word */}
          {on ? (sort.desc ? "↓" : "↑") : "↕"}
        </span>
      </button>
    </th>
  );
}
