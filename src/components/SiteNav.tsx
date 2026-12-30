/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { STEPS, stepIndexOf } from "@/lib/client/steps";

export default function SiteNav() {
  const pathname = usePathname();
  const current = stepIndexOf(pathname);
  return (
    <nav aria-label="Main" className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap font-bold tracking-tight text-slate-900"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="1" y="1" width="22" height="22" rx="5" fill="#4f46e5" />
            <path d="M1 8.5h22M8.6 8.5V23M15.8 8.5V23" stroke="#fff" strokeWidth="1.6" />
            <rect x="10.2" y="11" width="4" height="4" rx="1" fill="#f59e0b" />
          </svg>
          Timetable Studio
        </Link>
        <ol className="order-last flex w-full gap-1 overflow-x-auto lg:order-none lg:w-auto lg:flex-1">
          {STEPS.map((s, i) => (
            <li key={s.href}>
              <Link
                href={s.href}
                title={s.title}
                aria-current={i === current ? "step" : undefined}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium ${
                  i === current
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span className={i === current ? "text-indigo-200" : "text-slate-400"}>{i + 1}</span>
                {s.short}
              </Link>
            </li>
          ))}
        </ol>
        <Link
          href="/manual"
          className={`ml-auto whitespace-nowrap ${
            pathname === "/manual" ? "font-semibold text-indigo-700" : "text-slate-600 hover:text-indigo-600"
          }`}
        >
          Manual
        </Link>
      </div>
    </nav>
  );
}

/** "Back" and "Next" at the foot of every step. */
export function StepLinks() {
  const current = stepIndexOf(usePathname());
  if (current < 0) return null;
  const back = STEPS[current - 1];
  const next = STEPS[current + 1];
  return (
    <div className="mx-auto flex max-w-6xl justify-between gap-4 px-4 pb-10 text-sm font-medium sm:px-6">
      {back ? (
        <Link href={back.href} className="text-slate-500 hover:text-indigo-600">
          ← {back.title}
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link href={next.href} className="text-indigo-700 hover:underline">
          Next: {next.title} →
        </Link>
      )}
    </div>
  );
}

/** The two halves of the Data step. */
export function DataTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: "/import", label: "Upload & backup" },
    { href: "/data", label: "Edit tables" },
  ];
  return (
    <div className="mt-4 flex gap-5 border-b border-slate-200 text-sm font-medium">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={pathname === t.href ? "page" : undefined}
          className={`-mb-px border-b-2 px-1 pb-2 ${
            pathname === t.href
              ? "border-indigo-600 text-indigo-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
