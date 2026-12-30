/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// The clashes on the board, sorted by what is wrong, each with ways to fix it.

import { useState } from "react";
import type { Clash, ClashKind } from "@/lib/solver/engine";
import type { Suggestion } from "@/lib/solver/suggest";
import { btnPrimary } from "@/components/ui";

const KINDS: { kind: ClashKind; title: string }[] = [
  { kind: "room", title: "Rooms" },
  { kind: "teacher", title: "Teachers" },
  { kind: "students", title: "Students" },
  { kind: "time", title: "Times" },
];
const SHOWN = 5;

export type Idea = Suggestion & { text: string };

export default function ClashList({
  clashes,
  busy,
  onSuggest,
  onApply,
  onFixAll,
}: {
  clashes: Clash[];
  busy: string; // progress of "fix all", "" when idle
  onSuggest: (clash: Clash) => Promise<Idea[]>;
  onApply: (idea: Idea) => void;
  onFixAll: () => void;
}) {
  const [open, setOpen] = useState<{ text: string; ideas: Idea[] | null } | null>(null);

  async function toggle(clash: Clash) {
    if (open?.text === clash.text) return setOpen(null);
    setOpen({ text: clash.text, ideas: null });
    const ideas = await onSuggest(clash);
    // unless another clash was opened meanwhile
    setOpen((now) => (now?.text === clash.text ? { text: clash.text, ideas } : now));
  }

  const row = (clash: Clash, i: number) => (
    <li key={`${clash.text}|${i}`}>
      {clash.text}{" "}
      <button
        onClick={() => void toggle(clash)}
        aria-expanded={open?.text === clash.text}
        className="whitespace-nowrap font-medium underline underline-offset-2"
      >
        {open?.text === clash.text ? "Hide" : "Suggest a fix"}
      </button>
      {open?.text === clash.text && (
        <div className="my-2 rounded-lg border border-slate-200 bg-white p-3 text-slate-800">
          {open.ideas === null ? (
            <p>Looking for ways out…</p>
          ) : open.ideas.length === 0 ? (
            <p>
              No single change clears this one. Fix or unlock the classes around it first, or give the class to another
              teacher.
            </p>
          ) : (
            <ul className="space-y-2">
              {open.ideas.map((idea) => (
                <li key={idea.text} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    onClick={() => onApply(idea)}
                    className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-500"
                  >
                    Do this
                  </button>
                  <span className="min-w-60 flex-1">
                    {idea.text}
                    <span className="block text-slate-500">
                      Clears {idea.clears} clash{idea.clears > 1 ? "es" : ""}
                      {idea.comfort < -1 ? " and makes the week smoother" : idea.comfort > 5 ? ", but adds gaps" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button onClick={onFixAll} disabled={busy !== ""} className={btnPrimary}>
          {busy || "Fix all by moving classes"}
        </button>
        <span>Moves as few classes as it can. Locked classes and teachers stay as they are, and Undo brings it back.</span>
      </div>
      {KINDS.map(({ kind, title }) => {
        const list = clashes.filter((c) => c.kind === kind);
        if (list.length === 0) return null;
        return (
          <div key={kind} className="mt-3">
            <p className="font-semibold">
              {title} ({list.length})
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">{list.slice(0, SHOWN).map(row)}</ul>
            {list.length > SHOWN && (
              <details className="mt-1">
                <summary className="cursor-pointer pl-1 font-medium">Show {list.length - SHOWN} more</summary>
                <ul className="mt-1 list-disc space-y-1 pl-5">{list.slice(SHOWN).map(row)}</ul>
              </details>
            )}
          </div>
        );
      })}
    </>
  );
}
