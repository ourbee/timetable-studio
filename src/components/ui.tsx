/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Small shared building blocks, so every page looks and behaves the same.

import { ReactNode } from "react";

const base =
  "rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-default disabled:opacity-40";
export const btnPrimary = `${base} bg-indigo-600 text-white hover:bg-indigo-500`;
export const btnSecondary = `${base} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`;
export const btnDanger = `${base} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
export const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

export function Page({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {intro && <p className="mt-1 max-w-3xl text-slate-600">{intro}</p>}
      {children}
    </main>
  );
}

/** Stays in view while a long page scrolls underneath it. Always tall enough for a
 *  button, so nothing below moves when Save appears. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 mt-5 flex min-h-16 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
      {children}
    </div>
  );
}

/** The same at the foot of the window, for what comes after the choices above it. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 my-4 flex min-h-16 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-5 py-3 shadow-sm backdrop-blur">
      {children}
    </div>
  );
}

/** In place of the Save button while there is nothing to save. */
export function SavedNote() {
  return <span className="text-sm text-slate-500">Saved ✓</span>;
}

const TONES = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-red-200 bg-red-50 text-red-800",
  info: "border-sky-200 bg-sky-50 text-sky-800",
};
export type Tone = keyof typeof TONES;

export function Notice({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <div role="status" className={`mt-4 rounded-lg border px-4 py-3 text-sm ${TONES[tone]}`}>
      {children}
    </div>
  );
}

/** A list that shows its first few entries and folds the rest away. */
export function FoldedList({ items, show = 5 }: { items: ReactNode[]; show?: number }) {
  return (
    <>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.slice(0, show).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
      {items.length > show && (
        <details className="mt-1">
          <summary className="cursor-pointer pl-1 font-medium">
            Show {items.length - show} more
          </summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {items.slice(show).map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** A card whose contents open on request. */
export function Fold({
  title,
  summary,
  open,
  children,
}: {
  title: string;
  summary?: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open} className={`${card} mt-4`}>
      <summary className="cursor-pointer">
        <span className="font-semibold">{title}</span>
        {summary && <span className="ml-2 text-sm text-slate-500">{summary}</span>}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
