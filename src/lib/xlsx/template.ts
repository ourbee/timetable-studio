/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Builds the downloadable .xlsx template — blank or prefilled with the
// built-in sample. Runs in the browser (imported dynamically so the exceljs
// bundle only loads when the user actually clicks Download).

import ExcelJS from "exceljs";
import { Datasets, paperDisplayName } from "@/lib/model/types";
import { SHEETS } from "./sheets";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF3A4A63" },
};

function addDataSheet(
  wb: ExcelJS.Workbook,
  name: string,
  headers: readonly string[],
  rows: (string | number)[][]
) {
  const ws = wb.addWorksheet(name);
  ws.addRow([...headers]);
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.eachCell((cell) => (cell.fill = HEADER_FILL));
  rows.forEach((r) => ws.addRow(r));
  ws.columns.forEach((col, i) => {
    const longest = Math.max(
      headers[i]?.length ?? 10,
      ...rows.map((r) => String(r[i] ?? "").length)
    );
    col.width = Math.min(Math.max(longest + 3, 12), 44);
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function buildTemplateWorkbook(demo: Datasets | null): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Timetable Studio";

  // Instructions sheet first
  const info = wb.addWorksheet("READ ME FIRST");
  info.getColumn(1).width = 110;
  const lines: string[] = [
    "TIMETABLE STUDIO — DATA WORKBOOK",
    "",
    "Fill the first five sheets below (the sixth, Courses offered, is optional), then upload this file on the Data page.",
    "Not in this workbook: working days, periods, breaks and running semesters (set them on the Week page), and which teacher takes which class (fill that in on the Teachers page).",
    "The app checks everything and explains any problem in plain language before saving.",
    demo
      ? "This copy is PREFILLED with a complete sample college — study it, then replace with your own data."
      : "This is a BLANK template. Download the example copy too if you want a filled-in reference.",
    "",
  ];
  (Object.keys(SHEETS) as (keyof typeof SHEETS)[]).forEach((id) => {
    const s = SHEETS[id];
    lines.push(`■ ${s.name}`);
    s.help.forEach((h) => lines.push("   • " + h));
    lines.push("");
  });
  lines.forEach((text, i) => {
    const row = info.addRow([text]);
    if (i === 0) row.font = { bold: true, size: 14 };
    else if (text.startsWith("■")) row.font = { bold: true, size: 12 };
    row.alignment = { wrapText: true, vertical: "top" };
  });

  const d = demo;
  addDataSheet(wb, SHEETS.combinations.name, SHEETS.combinations.headers,
    d ? d.combinations.map((c) => [
      c.semester, c.major, c.component, c.compulsory ? "Yes" : "No", c.options.join(", "),
    ]) : []);
  addDataSheet(wb, SHEETS.papers.name, SHEETS.papers.headers,
    d ? d.papers.map((p) => {
      const auto = paperDisplayName(p.subject || p.department, p.component, p.semester);
      const title = p.title ?? (p.name && p.name !== auto ? p.name : "");
      return [
        p.subject || p.department, p.component, p.department, p.semester,
        p.sessionsPerWeek, p.periodsPerSession, p.roomType, title,
        p.maxGroup || "", p.sameTime ?? "", p.fixedTimes ?? "",
      ];
    }) : []);
  addDataSheet(wb, SHEETS.teachers.name, SHEETS.teachers.headers,
    d ? d.teachers.map((t) => [
      t.initials, t.name, t.department, t.rank, t.casMinPerWeek, t.maxPerWeek, t.offDay,
      t.multiDept ? "Yes" : "", (t.otherDepartments ?? []).join(", "), (t.papers ?? []).join(", "),
      t.unavailable ?? "", t.maxPerDay || "", t.maxInRow || "",
    ]) : []);
  addDataSheet(wb, SHEETS.enrolment.name, SHEETS.enrolment.headers,
    d ? d.enrolment.map((e) => [e.semester, e.major, e.component, e.option, e.students]) : []);
  addDataSheet(wb, SHEETS.rooms.name, SHEETS.rooms.headers,
    d ? d.rooms.map((r) => [
      r.room, r.capacity, r.type,
      (r.homeDepartments ?? []).join(", "), r.homeOnly ? "Yes" : "", r.unavailable ?? "",
    ]) : []);

  addDataSheet(wb, SHEETS.offerings.name, SHEETS.offerings.headers,
    d ? (d.offerings ?? []).map((o) => [o.department, o.component, o.semesters, o.minPerWeek || ""]) : []);

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
