/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// Extra classes a week for each department, one box per semester, beside the
// number the app suggests.

import type { DeptReport, ReserveRow } from "@/lib/model/feasibility";

export function ExtraClasses({
  departments,
  reserves,
  semesters,
  onChange,
}: {
  departments: DeptReport[];
  reserves: ReserveRow[];
  semesters: number[];
  onChange: (department: string, semester: number, count: number) => void;
}) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="py-1.5 pr-2">Department</th>
            <th className="py-1.5 pr-2">Classes/wk</th>
            <th className="py-1.5 pr-2">Can still take</th>
            <th className="py-1.5 pr-2">Suggested</th>
            {semesters.map((s) => (
              <th key={s} className="py-1.5 pr-2">Extra, Sem {s}</th>
            ))}
            <th className="py-1.5 pr-2">With extras</th>
          </tr>
        </thead>
        <tbody>
          {departments
            .filter((d) => d.extras.length > 0)
            .map((d) => {
              const left = Math.max(0, d.spare - d.extra);
              const idea = reserves.find((r) => r.department === d.department);
              return (
                <tr key={d.department} className="border-b border-slate-100 last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{d.department}</td>
                  <td className="py-1.5 pr-2">{d.demand - d.extra}</td>
                  <td className="py-1.5 pr-2">{left}</td>
                  <td className="py-1.5 pr-2">
                    {idea ? idea.total : "–"}
                    {!!idea?.shortfall && (
                      <span className="text-xs text-amber-700"> ({idea.shortfall} for CAS)</span>
                    )}
                  </td>
                  {semesters.map((s) => {
                    const box = d.extras.find((x) => x.semester === s);
                    if (!box) return <td key={s} className="py-1.5 pr-2 text-slate-400">–</td>;
                    const most = box.count + left;
                    return (
                      <td key={s} className="py-1.5 pr-2">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={most}
                            value={box.count || ""}
                            placeholder="0"
                            disabled={most === 0}
                            aria-label={`Extra classes for ${d.department}, semester ${s}`}
                            onChange={(e) => {
                              const n = Math.floor(Number(e.target.value)) || 0;
                              onChange(d.department, s, Math.min(most, Math.max(0, n)));
                            }}
                            className="w-14 rounded border border-slate-300 px-1.5 py-1 disabled:bg-slate-100"
                          />
                          <span className="text-xs text-slate-500">{box.who}</span>
                        </label>
                      </td>
                    );
                  })}
                  <td className="py-1.5 pr-2 font-semibold">{d.demand}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}
