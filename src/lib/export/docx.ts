/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Word (.docx) export: one landscape section per selected view. Loaded
// dynamically so the docx library stays out of the main bundle.

import {
  Document,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { FlatTable, WHOLE_COLLEGE } from "./views";

const HEAD_SHADE = "3A4A63";
const BREAK_SHADE = "FDF3DC";

function cellParagraphs(text: string, opts: { bold?: boolean; color?: string }) {
  const lines = text === "" ? [""] : text.split("\n");
  return lines.map(
    (line) =>
      new Paragraph({
        children: [
          new TextRun({ text: line, size: 14, bold: opts.bold, color: opts.color }),
        ],
        spacing: { after: 20 },
      })
  );
}

function viewTable(t: FlatTable): Table {
  const headRow = new TableRow({
    tableHeader: true,
    children: t.head.map(
      (h) =>
        new TableCell({
          shading: { type: ShadingType.SOLID, color: HEAD_SHADE },
          children: cellParagraphs(h, { bold: true, color: "FFFFFF" }),
        })
    ),
  });
  const rows = t.rows.map(
    (r) =>
      new TableRow({
        children: r.map(
          (cell, i) =>
            new TableCell({
              shading:
                cell === "— Break —"
                  ? { type: ShadingType.SOLID, color: BREAK_SHADE }
                  : undefined,
              children: cellParagraphs(cell, { bold: i === 0 }),
            })
        ),
      })
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headRow, ...rows],
  });
}

export async function buildTimetableDocx(
  tables: FlatTable[],
  unplacedNote: string[]
): Promise<Blob> {
  const sections = tables.map((t) => ({
    properties: {
      page: { size: { orientation: PageOrientation.LANDSCAPE } },
    },
    children: [
      ...(t.heading
        ? [new Paragraph({ children: [new TextRun({ text: t.heading, size: 20 })], spacing: { after: 80 } })]
        : []),
      new Paragraph({
        children: [new TextRun({ text: t.title, bold: true, size: 32 })],
        spacing: { after: 200 },
      }),
      viewTable(t),
      ...(t.title === WHOLE_COLLEGE && unplacedNote.length > 0
        ? [
            new Paragraph({
              children: [
                new TextRun({
                  text: `Not on the timetable (${unplacedNote.length}):`,
                  bold: true,
                  size: 20,
                }),
              ],
              spacing: { before: 300 },
            }),
            ...unplacedNote.map(
              (u) =>
                new Paragraph({
                  children: [new TextRun({ text: `• ${u}`, size: 20 })],
                })
            ),
          ]
        : []),
    ],
  }));

  const doc = new Document({ sections });
  return Packer.toBlob(doc);
}
