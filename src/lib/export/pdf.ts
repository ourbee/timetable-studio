/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// PDF export: one landscape A4 page (or more, if a grid overflows) per
// selected view. Loaded dynamically so jspdf stays out of the main bundle.

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { FlatTable, WHOLE_COLLEGE } from "./views";

export function buildTimetablePdf(
  tables: FlatTable[],
  unplacedNote: string[]
): Blob {
  const doc = new jsPDF({ orientation: "landscape", format: "a4", unit: "mm" });

  tables.forEach((t, i) => {
    if (i > 0) doc.addPage("a4", "landscape");
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text(t.title, 10, 12);
    if (t.heading) {
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.text(t.heading, 10, 17);
    }

    autoTable(doc, {
      startY: t.heading ? 20 : 16,
      head: [t.head],
      body: t.rows,
      theme: "grid",
      styles: {
        fontSize: 7,
        cellPadding: 1.5,
        valign: "top",
        lineColor: [203, 213, 225],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [58, 74, 99],
        textColor: 255,
        halign: "center",
        valign: "middle",
      },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 20 } },
      margin: { left: 10, right: 10, top: 19, bottom: 10 },
    });

    if (t.title === WHOLE_COLLEGE && unplacedNote.length > 0) {
      const y = (doc as unknown as { lastAutoTable: { finalY: number } })
        .lastAutoTable.finalY;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.text(`Not on the timetable (${unplacedNote.length}):`, 10, y + 7);
      doc.setFont("helvetica", "normal");
      doc.text(
        unplacedNote.map((u) => `• ${u}`),
        10,
        y + 12
      );
    }
  });

  return doc.output("blob");
}
