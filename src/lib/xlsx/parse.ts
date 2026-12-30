/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Parses an uploaded workbook back into Datasets.
// Tolerant of column order and header spelling variations; strict about
// content (validate.ts does the real checking afterwards).

import ExcelJS from "exceljs";
import {
  CombinationRow, Datasets, EnrolmentRow, OfferingRow, PaperRow, RoomRow, TeacherRow,
  paperDisplayName,
} from "@/lib/model/types";
import { SHEETS, SheetId, normHeader, sheetAliases, sheetOptional } from "./sheets";

export type ParseResult = {
  data: Datasets;
  problems: string[]; // sheet-level problems (missing sheet / missing column)
};

function cellText(cell: ExcelJS.Cell): string {
  // .text flattens rich text, formula results, dates etc. into a string
  return (cell.text ?? "").trim();
}

function toInt(s: string): number {
  const n = Number(s);
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
}

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const isYes = (s: string) => /^(y|t|1|✓)/i.test(s);

type RawRow = Record<string, string>; // normalized header → cell text

function readSheet(
  wb: ExcelJS.Workbook,
  id: SheetId,
  problems: string[]
): RawRow[] {
  const def = SHEETS[id];
  const ws = wb.worksheets.find(
    (w) => normHeader(w.name) === normHeader(def.name)
  );
  if (!ws) {
    problems.push(`Sheet "${def.name}" was not found in the workbook.`);
    return [];
  }

  // Map columns by header text on row 1. Legacy header names (see
  // sheetAliases) are folded onto their current equivalents, so workbooks
  // downloaded before a layout change still import.
  const aliases: Record<string, string> = {};
  Object.entries(sheetAliases(id)).forEach(([from, to]) => {
    aliases[normHeader(from)] = normHeader(to);
  });
  const colFor: Record<string, number> = {};
  ws.getRow(1).eachCell((cell, colNumber) => {
    const key = normHeader(cellText(cell));
    colFor[aliases[key] ?? key] = colNumber;
  });
  const optional = new Set(sheetOptional(id).map(normHeader));
  const missing = def.headers.filter(
    (h) => !(normHeader(h) in colFor) && !optional.has(normHeader(h))
  );
  if (missing.length > 0) {
    problems.push(
      `Sheet "${def.name}" is missing column(s): ${missing.join(", ")}. ` +
        "Please keep the template's header row."
    );
    return [];
  }

  const rows: RawRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw: RawRow = {};
    let empty = true;
    def.headers.forEach((h) => {
      const col = colFor[normHeader(h)];
      const v = col ? cellText(row.getCell(col)) : "";
      raw[normHeader(h)] = v;
      if (v !== "") empty = false;
    });
    if (!empty) rows.push(raw);
  });
  return rows;
}

export async function parseWorkbook(buffer: ArrayBuffer): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const problems: string[] = [];

  const combinations: CombinationRow[] = readSheet(wb, "combinations", problems).map((r) => ({
    semester: toInt(r[normHeader("Semester")]),
    major: r[normHeader("Major")],
    component: r[normHeader("Component")],
    compulsory: !/^n/i.test(r[normHeader("Compulsory")] || "yes"),
    options: list(r[normHeader("Options")]),
  }));

  const papers: PaperRow[] = readSheet(wb, "papers", problems).map((r) => {
    const department = r[normHeader("Department offered by")];
    // Legacy sheets left Subject blank when it equalled the Department.
    const subject = r[normHeader("Subject or Paper Name")] || department;
    const component = r[normHeader("Course Type")];
    const semester = toInt(r[normHeader("Semester")]);
    const title = r[normHeader("Paper title (optional)")];
    return {
      name: title || paperDisplayName(subject, component, semester),
      title,
      department,
      subject,
      semester,
      component,
      sessionsPerWeek: toInt(r[normHeader("Sessions per week")]),
      periodsPerSession: toInt(r[normHeader("Periods per session")] || "1"),
      roomType: r[normHeader("Room type")],
      maxGroup: toInt(r[normHeader("Largest group size")] || "0"),
      sameTime: r[normHeader("Same-time group")],
      fixedTimes: r[normHeader("Fixed times")],
    };
  });

  const teachers: TeacherRow[] = readSheet(wb, "teachers", problems).map((r) => ({
    initials: r[normHeader("Initials")],
    name: r[normHeader("Name")],
    department: r[normHeader("Department")],
    rank: r[normHeader("Rank")],
    casMinPerWeek: toInt(r[normHeader("Min classes (CAS)")] || "0"),
    maxPerWeek: toInt(r[normHeader("Max classes")] || "0"),
    offDay: r[normHeader("Off-day")],
    // naming a department says as much as writing Yes
    multiDept: isYes(
      r[normHeader("Teaches other departments")] || (r[normHeader("Other departments")] ? "yes" : "")
    ),
    otherDepartments: list(r[normHeader("Other departments")]),
    papers: list(r[normHeader("Papers they can teach")]),
    unavailable: r[normHeader("Unavailable times")],
    maxPerDay: toInt(r[normHeader("Max classes per day")] || "0"),
    maxInRow: toInt(r[normHeader("Max classes in a row")] || "0"),
  }));

  const enrolment: EnrolmentRow[] = readSheet(wb, "enrolment", problems).map((r) => ({
    semester: toInt(r[normHeader("Semester")]),
    major: r[normHeader("Major")],
    component: r[normHeader("Component")],
    option: r[normHeader("Option")],
    students: toInt(r[normHeader("Students")]),
  }));

  const rooms: RoomRow[] = readSheet(wb, "rooms", problems).map((r) => ({
    room: r[normHeader("Room")],
    capacity: toInt(r[normHeader("Capacity")]),
    type: r[normHeader("Type")] || "Lecture",
    homeDepartments: list(r[normHeader("Home departments")]),
    homeOnly: isYes(r[normHeader("Only for home departments")]),
    unavailable: r[normHeader("Unavailable times")],
  }));

  // Workbooks from before version 1.2 have no such sheet. Leave it undefined
  // then, so uploading one does not wipe what was typed in by hand.
  const offeringSheet = normHeader(SHEETS.offerings.name);
  const offerings: OfferingRow[] | undefined = wb.worksheets.some(
    (w) => normHeader(w.name) === offeringSheet
  )
    ? readSheet(wb, "offerings", problems).map((r) => ({
        department: r[normHeader("Department")],
        component: r[normHeader("Course Type")],
        semesters: r[normHeader("Semesters")],
        minPerWeek: toInt(r[normHeader("Min classes per week")] || "0"),
      }))
    : undefined;

  return { data: { combinations, papers, teachers, enrolment, rooms, offerings }, problems };
}
