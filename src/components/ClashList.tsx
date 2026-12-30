/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

// The clashes on the board: one line with the count and "Fix all", so the
// timetable stays in sight. The list, sorted by what is wrong and each with
// ways to fix it, opens on request.

import { useState } from "react";
import type { Clash, ClashKind } from "@/lib/solver/engine";
import type { Suggestion } from "@/lib/solver/suggest";
import { btnPrimary, btnSecondary } from "@/components/ui";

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
  note,
  busy,
  onSuggest,
  onApply,
  onFixAll,
}: {
  clashes: Clash[];
  note?: string; // why there may be clashes at all
  busy: string; // progress of "fix all", "" when idle
  onSuggest: (clash: Clash) => Promise<Idea[]>;
  onApply: (idea: Idea) => void;
  onFixAll: () => void;
}) {
  const [listed, setListed] = useState(false);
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

  const groups = KINDS.map((k) => ({ ...k, list: clashes.filter((c) => c.kind === k.kind) })).filter(
    (g) => g.list.length > 0
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="mr-auto">
          <span className="font-semibold">
            {clashes.length} clash{clashes.length > 1 ? "es" : ""}
          </span>{" "}
          · {groups.map((g) => `${g.title} ${g.list.length}`).join(" · ")}
        </p>
        <button
          onClick={onFixAll}
          disabled={busy !== ""}
          title="Moves as few classes as it can. Locked classes and teachers stay as they are, and Undo brings it back."
          className={btnPrimary}
        >
          {busy || "Fix all by moving classes"}
        </button>
        <button onClick={() => setListed(!listed)} aria-expanded={listed} className={btnSecondary}>
          {listed ? "Hide list" : "Show list"}
        </button>
      </div>
      {listed && (
        <p className="mt-2">
          {note && `${note} `}“Fix all” moves as few classes as it can. Locked classes and teachers stay as they are, and
          Undo brings it back.
        </p>
      )}
      {listed &&
        groups.map(({ kind, title, list }) => (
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
        ))}
    </>
  );
}
