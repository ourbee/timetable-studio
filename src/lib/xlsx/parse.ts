// Parses an uploaded workbook back into Datasets.
// Tolerant of column order and header spelling variations; strict about
// content (validate.ts does the real checking afterwards).

import ExcelJS from "exceljs";
import {
  CombinationRow, Datasets, EnrolmentRow, PaperRow, RoomRow, TeacherRow,
} from "@/lib/model/types";
import { SHEETS, SheetId, normHeader } from "./sheets";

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

  // Map columns by header text on row 1
  const colFor: Record<string, number> = {};
  ws.getRow(1).eachCell((cell, colNumber) => {
    colFor[normHeader(cellText(cell))] = colNumber;
  });
  const missing = def.headers.filter((h) => !(normHeader(h) in colFor));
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
      const v = cellText(row.getCell(colFor[normHeader(h)]));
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
    options: r[normHeader("Options")]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  }));

  const papers: PaperRow[] = readSheet(wb, "papers", problems).map((r) => {
    const department = r[normHeader("Department")];
    return {
      name: r[normHeader("Paper")],
      department,
      subject: r[normHeader("Subject")] || department,
      semester: toInt(r[normHeader("Semester")]),
      component: r[normHeader("Component")],
      sessionsPerWeek: toInt(r[normHeader("Sessions per week")]),
      periodsPerSession: toInt(r[normHeader("Periods per session")] || "1"),
      roomType: r[normHeader("Room type")],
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
  }));

  return { data: { combinations, papers, teachers, enrolment, rooms }, problems };
}
