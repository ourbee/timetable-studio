/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The one ordered path through the app. The menu, the "Next" link at the foot
// of every page and the home page all read from here.

export type Step = {
  href: string;
  short: string; // in the menu
  title: string; // on the home page and the "Next" link
  blurb: string;
  also?: string[]; // other pages that belong to this step
};

export const STEPS: Step[] = [
  {
    href: "/settings",
    short: "Week",
    title: "Set your week",
    blurb: "Working days, periods, breaks and the semesters in session.",
  },
  {
    href: "/import",
    short: "Data",
    title: "Add your data",
    blurb:
      "Upload the filled Excel template, or load the sample. You can also type straight into the tables.",
    also: ["/data"],
  },
  {
    href: "/feasibility",
    short: "Check",
    title: "Check it's possible",
    blurb: "A plain-English report on whether a clash-free timetable can fit.",
  },
  {
    href: "/generate",
    short: "Generate",
    title: "Generate the timetable",
    blurb: "Build a clash-free draft in seconds.",
  },
  {
    href: "/editor",
    short: "Edit",
    title: "Adjust by hand",
    blurb: "Move, lock or re-room classes. Clashes are caught as you work, with ways to fix them.",
  },
  {
    href: "/assign",
    short: "Teachers",
    title: "Assign teachers",
    blurb: "Each department fills in its teachers' initials.",
  },
  {
    href: "/export",
    short: "Export",
    title: "Export",
    blurb: "Download the finished timetable as Excel, PDF or Word.",
  },
];

export const stepIndexOf = (pathname: string) =>
  STEPS.findIndex((s) => s.href === pathname || s.also?.includes(pathname));
