/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Editable .xlsx export: one worksheet per selected view (master, semesters,
// cohorts, departments, rooms). Loaded dynamically so exceljs stays out of the main
// bundle.

import ExcelJS from "exceljs";
import { FlatTable, WHOLE_COLLEGE } from "./views";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF3A4A63" },
};
const BREAK_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFDF3DC" },
};
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

export async function buildTimetableWorkbook(
  tables: FlatTable[],
  unplacedNote: string[]
): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Timetable Studio";

  tables.forEach((t, ti) => {
    const ws = wb.addWorksheet(t.sheetName);

    const title = ws.addRow([t.title]);
    title.font = { bold: true, size: 14 };
    ws.addRow(t.heading ? [t.heading] : []);

    const head = ws.addRow(t.head);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.eachCell((c) => {
      c.fill = HEADER_FILL;
      c.border = BORDER;
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });

    t.rows.forEach((r) => {
      const row = ws.addRow(r);
      row.eachCell((c, col) => {
        c.border = BORDER;
        c.alignment = { wrapText: true, vertical: "top" };
        if (col === 1) c.font = { bold: true };
        if (c.text === "— Break —") {
          c.fill = BREAK_FILL;
          c.alignment = { vertical: "middle", horizontal: "center" };
        }
      });
    });

    ws.getColumn(1).width = 12;
    for (let c = 2; c <= t.head.length; c++) ws.getColumn(c).width = 38;
    ws.views = [{ state: "frozen", ySplit: 3 }];

    // Unplaced classes belong on the master sheet only
    if (ti === 0 && unplacedNote.length > 0 && t.title === WHOLE_COLLEGE) {
      ws.addRow([]);
      const warn = ws.addRow([`Not on the timetable (${unplacedNote.length}):`]);
      warn.font = { bold: true, color: { argb: "FF9A3412" } };
      unplacedNote.forEach((u) => ws.addRow([`• ${u}`]));
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
