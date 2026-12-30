/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// What each major studies, one semester at a time, as the planner reads it.

import { useState } from "react";
import type { StudentCombination } from "@/lib/model/feasibility";

export function CombinationList({ items }: { items: StudentCombination[] }) {
  const semesters = [...new Set(items.map((c) => c.semester))];
  const [semester, setSemester] = useState(semesters[0]);
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Semester">
        {semesters.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === semester}
            onClick={() => setSemester(s)}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              s === semester
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            Sem {s}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {items
          .filter((c) => c.semester === semester)
          .map((c) => (
            <section key={c.major} className="rounded-lg border border-slate-200 px-4 py-3 text-sm">
              <h3 className="font-semibold">
                {c.major}
                <span className="ml-2 font-normal text-slate-500">
                  {c.strength === null ? "number of students not given" : `${c.strength} students`}
                </span>
              </h3>
              <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1">
                {c.courses.map((course, i) => (
                  <div key={i} className="contents">
                    <dt className="text-slate-500">{course.component}</dt>
                    <dd>
                      {course.options.length > 1 && (
                        <span className="text-slate-500">one of {course.options.length}: </span>
                      )}
                      {course.options.map((o, j) => (
                        <span key={j}>
                          {j > 0 && ", "}
                          {o.noPaper ? (
                            <span className="font-medium text-red-700">{o.subject} (no paper)</span>
                          ) : (
                            o.subject
                          )}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
      </div>
    </>
  );
}
