import type { jsPDF } from "jspdf";

export interface PdfSection {
  heading: string;
  /** Short text shown on the right of the heading, e.g. total hours. */
  total: string;
  rows: (string | number)[][];
  /** Large title printed above the table, outside it, to separate groups of tables. */
  groupTitle?: string;
  columns?: string[];
  /** Overrides the report column widths and right-aligned columns for this table. */
  columnWidths?: number[];
  numericColumns?: number[];
  /** Prints the rows two by two, side by side, repeating the columns (e.g. 4 columns become 8). */
  paired?: boolean;
}

/** Cell values drawn as a vector tick / cross (the PDF font has no such glyphs). */
export const PDF_TICK = "\u0001tick";
export const PDF_CROSS = "\u0001cross";

export interface PdfReport {
  filename: string;
  title: string;
  subtitle?: string;
  /** Full machine name, printed under the title. */
  machineName?: string;
  /** Active filters, printed under the title. */
  filters?: string[];
  /** Key figures shown as boxes above the tables. */
  summary: { label: string; value: string; note?: string }[];
  columns: string[];
  /** Column indexes (0-based) to right-align, e.g. hours. */
  numericColumns?: number[];
  sections: PdfSection[];
  /** Column widths as fractions of the table width; every table uses them so columns line up. */
  columnWidths?: number[];
}

const GREEN: [number, number, number] = [22, 101, 52];
const INK: [number, number, number] = [31, 41, 36];
const MUTED: [number, number, number] = [107, 114, 110];
const TINT: [number, number, number] = [236, 245, 238];

async function loadLogo(): Promise<string | null> {
  try {
    const response = await fetch("/ocima-logo.png");
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function downloadPdf(report: PdfReport): Promise<void> {
  const [{ jsPDF: PDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc: jsPDF = new PDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const generated = new Date().toLocaleString("it-IT", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const logo = await loadLogo();
  let y = margin;
  let titleX = margin;
  doc.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(9);
  doc.text(`Generato il ${generated}`, pageWidth - margin, y + 4, { align: "right" });

  y += 28;
  // The logo sits on the same line as the title.
  if (logo) {
    const height = 78;
    const props = doc.getImageProperties(logo);
    const logoWidth = (props.width / props.height) * height;
    doc.addImage(logo, "PNG", margin, y - 28, logoWidth, height);
    titleX = margin + logoWidth + 14;
  }
  doc.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(20);
  doc.text(report.title, titleX, y);
  if (report.machineName) {
    y += 17;
    doc.setTextColor(...GREEN).setFont("helvetica", "bold").setFontSize(12);
    doc.text(report.machineName, titleX, y);
  }
  if (report.subtitle) {
    y += 18;
    doc.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(11);
    doc.text(report.subtitle, titleX, y);
  }
  if (report.filters?.length) {
    y += 15;
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(report.filters.join("  ·  "), pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += (lines.length - 1) * 11;
  }

  y += 16;
  const gap = 10;
  const perRow = 4;
  const boxHeight = 52;
  const boxWidth = (pageWidth - margin * 2 - gap * (perRow - 1)) / perRow;
  report.summary.forEach((item, index) => {
    const x = margin + (index % perRow) * (boxWidth + gap);
    const top = y + Math.floor(index / perRow) * (boxHeight + gap);
    doc.setFillColor(...TINT).roundedRect(x, top, boxWidth, boxHeight, 5, 5, "F");
    doc.setTextColor(...MUTED).setFont("helvetica", "bold").setFontSize(7.5);
    doc.text(item.label.toUpperCase(), x + 10, top + 13);
    doc.setTextColor(...GREEN).setFont("helvetica", "bold").setFontSize(14);
    doc.text(item.value, x + 10, top + 31);
    if (item.note) {
      doc.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(7);
      doc.text(doc.splitTextToSize(item.note, boxWidth - 20).slice(0, 2), x + 10, top + 41);
    }
  });
  const summaryRows = Math.ceil(report.summary.length / perRow);
  y += summaryRows * boxHeight + (summaryRows - 1) * gap + 16;

  const tableWidth = pageWidth - margin * 2;

  for (const section of report.sections) {
    if (y > pageHeight - (section.groupTitle ? 140 : 90)) {
      doc.addPage();
      y = margin;
    }
    if (section.groupTitle) {
      y += 10;
      doc.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(20);
      doc.text(section.groupTitle, margin, y + 14);
      doc.setDrawColor(...GREEN).setLineWidth(1.5).line(margin, y + 22, pageWidth - margin, y + 22);
      y += 32;
    }
    const baseColumns = section.columns ?? report.columns;
    const baseWidths = section.columnWidths ?? report.columnWidths;
    const baseNumeric = section.numericColumns ?? report.numericColumns ?? [];
    const paired = Boolean(section.paired);
    const n = baseColumns.length;
    const columns = paired ? [...baseColumns, ...baseColumns] : baseColumns;
    const widths = paired && baseWidths ? [...baseWidths, ...baseWidths].map((w) => w / 2) : baseWidths;
    const numeric = paired ? [...baseNumeric, ...baseNumeric.map((i) => i + n)] : baseNumeric;
    const rows = paired
      ? Array.from({ length: Math.ceil(section.rows.length / 2) }, (_, i) => {
          const left = section.rows[i * 2];
          const right = section.rows[i * 2 + 1] ?? left.map(() => "");
          return [...left, ...right];
        })
      : section.rows;
    const columnStyles = Object.fromEntries(
      columns.map((_, index) => [
        index,
        {
          ...(numeric.includes(index) ? { halign: "right" as const } : {}),
          ...(widths?.[index] ? { cellWidth: widths[index] * tableWidth } : {}),
        },
      ]),
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, bottom: 40 },
      head: [
        [
          {
            content: section.heading,
            colSpan: columns.length - (paired ? 4 : 2),
            styles: { halign: "left", fillColor: GREEN, textColor: 255, fontSize: 10 },
          },
          {
            content: section.total,
            colSpan: paired ? 4 : 2,
            styles: { halign: "right", fillColor: GREEN, textColor: 255, fontSize: 10 },
          },
        ],
        columns.map((column, index) => ({
          content: column,
          styles: {
            halign: numeric.includes(index) ? ("right" as const) : ("left" as const),
            fillColor: TINT,
            textColor: INK,
          },
        })),
      ],
      body: rows.map((row) => row.map(String)),
      styles: { font: "helvetica", fontSize: paired ? 7.5 : 8.5, cellPadding: paired ? 2.5 : 4, textColor: INK, overflow: "linebreak" },
      didParseCell: (data) => {
        if (data.section === "body" && (data.cell.raw === PDF_TICK || data.cell.raw === PDF_CROSS)) {
          data.cell.text = [""];
        }
      },
      didDrawCell: (data) => {
        if (paired && data.column.index === n && (data.section === "body" || (data.section === "head" && data.row.index === 1))) {
          doc.setDrawColor(...GREEN).setLineWidth(0.8);
          doc.line(data.cell.x, data.cell.y, data.cell.x, data.cell.y + data.cell.height);
        }
        if (data.section !== "body") return;
        const { x, y: top, width, height } = data.cell;
        const cx = x + width / 2;
        const cy = top + height / 2;
        if (data.cell.raw === PDF_TICK) {
          doc.setDrawColor(...GREEN).setLineWidth(1.4);
          doc.line(cx - 4, cy, cx - 1, cy + 3.5);
          doc.line(cx - 1, cy + 3.5, cx + 5, cy - 4);
        } else if (data.cell.raw === PDF_CROSS) {
          doc.setDrawColor(190, 30, 30).setLineWidth(1.4);
          doc.line(cx - 3.5, cy - 3.5, cx + 3.5, cy + 3.5);
          doc.line(cx - 3.5, cy + 3.5, cx + 3.5, cy - 3.5);
        }
      },
      alternateRowStyles: { fillColor: [248, 250, 249] },
      columnStyles,
      tableWidth,
      showHead: "everyPage",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(8);
    doc.text("PMS OCIMA", margin, pageHeight - 20);
    doc.text(`Pagina ${page} di ${pages}`, pageWidth - margin, pageHeight - 20, { align: "right" });
  }

  doc.save(report.filename);
}
