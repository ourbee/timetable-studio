/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// A plain table of text for the manual, sortable like the others.

import { SortTh } from "@/components/SortTh";
import { sortRows, useSort } from "@/lib/client/sort";

export function ManualTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const sorter = useSort();
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-slate-50 text-left">
            {headers.map((h, i) => (
              <SortTh key={h} by={String(i)} {...sorter} className="border border-slate-200 px-2 py-1.5">
                {h}
              </SortTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortRows(rows, sorter.sort, (r, by) => r[Number(by)]).map((r) => (
            <tr key={r[0]}>
              {r.map((text, i) => (
                <td key={i} className={`border border-slate-200 px-2 py-1.5 ${i === 0 ? "font-medium" : ""}`}>
                  {text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
