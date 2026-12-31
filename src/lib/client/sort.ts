/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Sorting for the tables on screen. It only changes what is shown: the stored
// rows always keep their own order.

import { useState } from "react";
import { DAY_NAMES } from "@/lib/model/types";

export type Sort = { by: string; desc: boolean } | null;
/** null, undefined and "" are blanks, which always go last. */
export type SortValue = string | number | null | undefined;

/** A first click sorts upwards, a second downwards, a third puts the rows back. */
export function nextSort(sort: Sort, by: string): Sort {
  if (sort?.by !== by) return { by, desc: false };
  return sort.desc ? null : { by, desc: true };
}

// "Room 2" before "Room 10", and capitals make no difference
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function sortRows<T>(rows: T[], sort: Sort, value: (row: T, by: string) => SortValue): T[] {
  if (!sort) return rows;
  const blank = (v: SortValue) => v === null || v === undefined || v === "";
  return rows
    .map((row) => ({ row, v: value(row, sort.by) }))
    .sort((a, b) => {
      if (blank(a.v) || blank(b.v)) return Number(blank(a.v)) - Number(blank(b.v));
      const d =
        typeof a.v === "number" && typeof b.v === "number"
          ? a.v - b.v
          : collator.compare(String(a.v), String(b.v));
      return sort.desc ? -d : d;
    })
    .map((x) => x.row);
}

/** Days in the order of the week, not of the alphabet. */
export function dayValue(day: string): SortValue {
  const i = (DAY_NAMES as readonly string[]).indexOf(day);
  return i < 0 ? day : i;
}

export function useSort() {
  const [sort, setSort] = useState<Sort>(null);
  return { sort, onSort: (by: string) => setSort((s) => nextSort(s, by)) };
}
