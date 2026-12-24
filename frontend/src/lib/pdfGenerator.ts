import type {
  ErpFeePayment,
  ErpProgressExamCard,
  ErpStudentProgressResponse,
} from "./erpApi";
import { bytesToBase64, saveFileToDevice } from "./nativeDownload";

export interface PdfReceiptStudentInfo {
  admissionNo: string;
  studentName: string;
  grade: string;
  section: string;
  rollNo?: string;
  guardianName?: string;
  isIit?: boolean;
}

export interface PdfDownloadResult {
  method: "share" | "download" | "cancelled";
  filename: string;
}

export interface FeeReceiptPdfInput {
  payment: ErpFeePayment;
  student: PdfReceiptStudentInfo;
  isIit?: boolean;
  totalFee: number;
  iitFee?: number;
  concession: number;
  netFee?: number;
  paidAmount: number;
  balanceDue: number;
  regularPaid?: number;
  regularBalanceDue?: number;
  iitPaid?: number;
  iitBalanceDue?: number;
}

export interface ProgressCardPdfInput {
  student: ErpStudentProgressResponse["student"];
  examCard: ErpProgressExamCard;
}

const PAGE_W = 595;
const PAGE_H = 842;

const COLOR_GREEN: [number, number, number] = [0.141, 0.294, 0.235]; // #244B3C
const COLOR_CREAM: [number, number, number] = [0.992, 0.965, 0.925]; // #FDF6EC
const COLOR_AMBER_BORDER: [number, number, number] = [0.929, 0.788, 0.451];
const COLOR_SLATE_900: [number, number, number] = [0.059, 0.09, 0.165];
const COLOR_SLATE_600: [number, number, number] = [0.278, 0.333, 0.412];
const COLOR_SLATE_400: [number, number, number] = [0.58, 0.639, 0.722];
const COLOR_SLATE_100: [number, number, number] = [0.973, 0.98, 0.988];
const COLOR_BORDER: [number, number, number] = [0.82, 0.855, 0.898];
const COLOR_WHITE: [number, number, number] = [1, 1, 1];
const COLOR_EMERALD: [number, number, number] = [0.016, 0.471, 0.341];
const COLOR_EMERALD_BG: [number, number, number] = [0.925, 0.992, 0.961];
const COLOR_ROSE: [number, number, number] = [0.882, 0.114, 0.282];
const COLOR_AMBER_TEXT: [number, number, number] = [0.706, 0.325, 0.035];
const COLOR_AMBER_BG: [number, number, number] = [1, 0.984, 0.922];

function sanitizePdfText(raw: unknown): string {
  return String(raw ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/[–—]/g, "-")
    .replace(/[•·]/g, "|")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePdfString(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ("ilI.,!|:;'` ".includes(ch)) units += 0.28;
    else if ("ftjr()[]".includes(ch)) units += 0.34;
    else if ("MW@#%&".includes(ch)) units += 0.85;
    else if (ch >= "A" && ch <= "Z") units += 0.66;
    else units += 0.54;
  }
  return units * fontSize * (bold ? 1.05 : 1);
}

function truncateToWidth(
  text: string,
  maxWidth: number,
  fontSize: number,
  bold = false
): string {
  const clean = sanitizePdfText(text);
  if (estimateTextWidth(clean, fontSize, bold) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 3 && estimateTextWidth(`${out}...`, fontSize, bold) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function formatRs(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

class PdfCanvas {
  private ops: string[] = [];

  private py(yTop: number): number {
    return PAGE_H - yTop;
  }

  fillRect(
    x: number,
    yTop: number,
    w: number,
    h: number,
    rgb: [number, number, number]
  ): void {
    const y = PAGE_H - yTop - h;
    this.ops.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`,
      `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`
    );
  }

  strokeRect(
    x: number,
    yTop: number,
    w: number,
    h: number,
    rgb: [number, number, number],
    lineWidth = 0.8
  ): void {
    const y = PAGE_H - yTop - h;
    this.ops.push(
      `${lineWidth.toFixed(2)} w`,
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG`,
      `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`
    );
  }

  drawLine(
    x1: number,
    yTop1: number,
    x2: number,
    yTop2: number,
    rgb: [number, number, number],
    lineWidth = 0.7
  ): void {
    this.ops.push(
      `${lineWidth.toFixed(2)} w`,
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG`,
      `${x1.toFixed(2)} ${this.py(yTop1).toFixed(2)} m ${x2.toFixed(2)} ${this.py(yTop2).toFixed(2)} l S`
    );
  }

  drawText(
    rawText: string,
    x: number,
    yTopBaseline: number,
    options?: {
      font?: "F1" | "F2" | "F3";
      size?: number;
      color?: [number, number, number];
      align?: "left" | "right" | "center";
      maxWidth?: number;
    }
  ): void {
    const font = options?.font ?? "F1";
    const size = options?.size ?? 10;
    const color = options?.color ?? COLOR_SLATE_900;
    const align = options?.align ?? "left";
    const isBold = font === "F2" || font === "F3";

    const clean =
      options?.maxWidth !== undefined
        ? truncateToWidth(rawText, options.maxWidth, size, isBold)
        : sanitizePdfText(rawText);

    const width = estimateTextWidth(clean, size, isBold);
    let drawX = x;
    if (align === "right") {
      drawX = x - width;
    } else if (align === "center") {
      drawX = x - width / 2;
    }

    const escaped = escapePdfString(clean);
    const py = this.py(yTopBaseline);
    this.ops.push(
      `BT`,
      `/${font} ${size.toFixed(1)} Tf`,
      `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`,
      `1 0 0 1 ${drawX.toFixed(2)} ${py.toFixed(2)} Tm`,
      `(${escaped}) Tj`,
      `ET`
    );
  }

  buildPdfBytes(): Uint8Array {
    const streamBody = this.ops.join("\n");
    const encoder = new TextEncoder();
    const streamBytes = encoder.encode(streamBody);

    const objects: string[] = [
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n`,
      "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
      "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
      "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
      `7 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    ];

    const chunks: Uint8Array[] = [];
    const headerBytes = encoder.encode("%PDF-1.4\n");
    chunks.push(headerBytes);

    let offset = headerBytes.length;
    const offsets: number[] = [0];

    for (const objStr of objects) {
      offsets.push(offset);
      const objBytes = encoder.encode(objStr);
      chunks.push(objBytes);
      offset += objBytes.length;
    }

    const xrefStart = offset;
    const xrefLines = [
      `xref`,
      `0 ${objects.length + 1}`,
      `0000000000 65535 f `,
      ...offsets.slice(1).map((off) => `${String(off).padStart(10, "0")} 00000 n `),
      `trailer`,
      `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
      `startxref`,
      `${xrefStart}`,
      `%%EOF`,
    ];
    chunks.push(encoder.encode(xrefLines.join("\n") + "\n"));

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      result.set(c, pos);
      pos += c.length;
    }
    return result;
  }
}

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9_.-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const base = (cleaned || fallback).replace(/\.(pdf|html|txt)$/i, "");
  return `${base}.pdf`;
}

async function deliverPdfBytes(
  bytes: Uint8Array,
  rawFilename: string,
  _title: string
): Promise<PdfDownloadResult> {
  const filename = sanitizeFilename(rawFilename, "VBHS_Document");
  const base64 = bytesToBase64(bytes);

  await saveFileToDevice({
    base64Data: base64,
    fileName: filename,
    mimeType: "application/pdf",
  });

  return { method: "download", filename };
}

function drawSchoolHeader(
  pdf: PdfCanvas,
  subtitleRight: string
): number {
  const margin = 36;
  const contentW = PAGE_W - margin * 2;

  // Chalkboard green header banner
  pdf.fillRect(margin, 32, contentW, 64, COLOR_GREEN);
  pdf.drawText("VIJAYA BHARATHI ENGLISH MEDIUM HIGH SCHOOL", margin + 16, 58, {
    font: "F2",
    size: 13.5,
    color: COLOR_WHITE,
  });
  pdf.drawText(
    `Madanapalle, Andhra Pradesh  |  ${subtitleRight}`,
    margin + 16,
    78,
    {
      font: "F1",
      size: 9.5,
      color: [0.992, 0.902, 0.541],
    }
  );
  return 112;
}

export async function downloadFeeReceiptPdf(
  input: FeeReceiptPdfInput
): Promise<PdfDownloadResult> {
  const { payment, student, totalFee, concession, paidAmount, balanceDue } = input;
  const effectiveIitFee = input.isIit ? Math.max(0, Number(input.iitFee || 0)) : 0;
  const showIitBreakdown = Boolean(input.isIit && effectiveIitFee > 0);
  const netPayable =
    input.netFee !== undefined
      ? input.netFee
      : Math.max(0, totalFee + effectiveIitFee - concession);
  const pdf = new PdfCanvas();

  const margin = 36;
  const contentW = PAGE_W - margin * 2;
  let y = drawSchoolHeader(pdf, "OFFICIAL FEE RECEIPT");

  // Outer card frame
  const extraHeight = showIitBreakdown ? 78 : 0;
  const cardStartY = y;
  pdf.strokeRect(margin, cardStartY, contentW, 560 + extraHeight, COLOR_BORDER, 1);

  // Receipt No + Date + PAID badge strip
  pdf.fillRect(margin + 14, y + 14, contentW - 28, 44, COLOR_CREAM);
  pdf.strokeRect(margin + 14, y + 14, contentW - 28, 44, COLOR_AMBER_BORDER, 0.8);

  pdf.drawText("RECEIPT NO.", margin + 26, y + 30, {
    font: "F2",
    size: 8,
    color: COLOR_SLATE_600,
  });
  pdf.drawText(payment.receiptNo || "-", margin + 26, y + 46, {
    font: "F3",
    size: 11.5,
    color: COLOR_GREEN,
  });

  pdf.drawText("PAYMENT DATE", margin + 240, y + 30, {
    font: "F2",
    size: 8,
    color: COLOR_SLATE_600,
  });
  pdf.drawText(payment.date || "-", margin + 240, y + 46, {
    font: "F2",
    size: 10.5,
    color: COLOR_SLATE_900,
  });

  // PAID & VERIFIED badge
  pdf.fillRect(margin + contentW - 126, y + 23, 98, 24, COLOR_EMERALD_BG);
  pdf.strokeRect(margin + contentW - 126, y + 23, 98, 24, COLOR_EMERALD, 0.8);
  pdf.drawText("PAID & VERIFIED", margin + contentW - 77, y + 38.5, {
    font: "F2",
    size: 8,
    color: COLOR_EMERALD,
    align: "center",
  });

  y += 74;

  // Student Details Section
  pdf.drawText("STUDENT DETAILS", margin + 16, y, {
    font: "F2",
    size: 9,
    color: COLOR_GREEN,
  });
  y += 8;

  const studentRows: Array<[string, string]> = [
    ["Student Name", student.studentName || "-"],
    ["Admission No.", student.admissionNo || "-"],
    ["Class & Section", `${student.grade || "-"} - Section ${student.section || "A"}`],
  ];
  if (student.rollNo) studentRows.push(["Roll No.", String(student.rollNo)]);
  if (student.guardianName) studentRows.push(["Parent / Guardian", student.guardianName]);

  const rowH = 26;
  const labelW = 165;
  const tableW = contentW - 28;
  for (let i = 0; i < studentRows.length; i++) {
    const ry = y + i * rowH;
    pdf.fillRect(
      margin + 14,
      ry,
      tableW,
      rowH,
      i % 2 === 0 ? COLOR_WHITE : COLOR_SLATE_100
    );
    pdf.strokeRect(margin + 14, ry, tableW, rowH, COLOR_BORDER, 0.6);
    pdf.drawLine(margin + 14 + labelW, ry, margin + 14 + labelW, ry + rowH, COLOR_BORDER, 0.6);

    pdf.drawText(studentRows[i][0], margin + 24, ry + 16.5, {
      font: "F2",
      size: 9.5,
      color: COLOR_SLATE_600,
    });
    pdf.drawText(studentRows[i][1], margin + 14 + labelW + 12, ry + 16.5, {
      font: i === 0 ? "F2" : "F1",
      size: 10,
      color: COLOR_SLATE_900,
      maxWidth: tableW - labelW - 24,
    });
  }

  y += studentRows.length * rowH + 22;

  // Payment Details Section
  pdf.drawText("PAYMENT DETAILS", margin + 16, y, {
    font: "F2",
    size: 9,
    color: COLOR_GREEN,
  });
  y += 8;

  const payRows: Array<[string, string, boolean]> = [
    ["Fee Head", payment.feeHead || "Tuition Fee", false],
    ["Payment Mode", payment.paymentMode || "Cash", false],
  ];
  if (payment.remarks) {
    payRows.push(["Remarks", payment.remarks, false]);
  }
  payRows.push(["Amount Paid", formatRs(payment.amount), true]);

  for (let i = 0; i < payRows.length; i++) {
    const ry = y + i * rowH;
    const isHighlight = payRows[i][2];
    pdf.fillRect(
      margin + 14,
      ry,
      tableW,
      rowH,
      isHighlight ? COLOR_EMERALD_BG : i % 2 === 0 ? COLOR_WHITE : COLOR_SLATE_100
    );
    pdf.strokeRect(margin + 14, ry, tableW, rowH, COLOR_BORDER, 0.6);
    pdf.drawLine(margin + 14 + labelW, ry, margin + 14 + labelW, ry + rowH, COLOR_BORDER, 0.6);

    pdf.drawText(payRows[i][0], margin + 24, ry + 16.5, {
      font: "F2",
      size: 9.5,
      color: isHighlight ? COLOR_EMERALD : COLOR_SLATE_600,
    });
    pdf.drawText(payRows[i][1], margin + 14 + labelW + 12, ry + 16.5, {
      font: "F2",
      size: isHighlight ? 11.5 : 10,
      color: isHighlight ? COLOR_EMERALD : COLOR_SLATE_900,
      maxWidth: tableW - labelW - 24,
    });
  }

  y += payRows.length * rowH + 18;

  if (showIitBreakdown) {
    pdf.drawText("FEE BREAKDOWN", margin + 16, y, {
      font: "F2",
      size: 9,
      color: COLOR_GREEN,
    });
    y += 8;

    const regPaidText =
      input.regularPaid !== undefined ? `  |  Paid: ${formatRs(input.regularPaid)}` : "";
    const regDueText =
      input.regularBalanceDue !== undefined
        ? `  |  Due: ${formatRs(input.regularBalanceDue)}`
        : "";
    const iitPaidText =
      input.iitPaid !== undefined ? `  |  Paid: ${formatRs(input.iitPaid)}` : "";
    const iitDueText =
      input.iitBalanceDue !== undefined
        ? `  |  Due: ${formatRs(input.iitBalanceDue)}`
        : "";

    const breakdownRows: Array<[string, string]> = [
      ["School Fee", `${formatRs(totalFee)}${regPaidText}${regDueText}`],
      ["IIT Fee", `${formatRs(effectiveIitFee)}${iitPaidText}${iitDueText}`],
    ];

    const bdRowH = 24;
    for (let i = 0; i < breakdownRows.length; i++) {
      const ry = y + i * bdRowH;
      pdf.fillRect(
        margin + 14,
        ry,
        tableW,
        bdRowH,
        i === 1 ? COLOR_CREAM : COLOR_WHITE
      );
      pdf.strokeRect(margin + 14, ry, tableW, bdRowH, COLOR_BORDER, 0.6);
      pdf.drawLine(
        margin + 14 + labelW,
        ry,
        margin + 14 + labelW,
        ry + bdRowH,
        COLOR_BORDER,
        0.6
      );

      pdf.drawText(breakdownRows[i][0], margin + 24, ry + 15.5, {
        font: "F2",
        size: 9.5,
        color: i === 1 ? COLOR_AMBER_TEXT : COLOR_SLATE_600,
      });
      pdf.drawText(breakdownRows[i][1], margin + 14 + labelW + 12, ry + 15.5, {
        font: "F2",
        size: 9.5,
        color: COLOR_SLATE_900,
        maxWidth: tableW - labelW - 24,
      });
    }

    y += breakdownRows.length * bdRowH + 18;
  }

  // Ledger Summary 3 Boxes
  const boxGap = 10;
  const boxW = (tableW - boxGap * 2) / 3;
  const summaryBoxes: Array<{
    label: string;
    value: string;
    color: [number, number, number];
  }> = [
    { label: "NET ANNUAL FEE", value: formatRs(netPayable), color: COLOR_SLATE_900 },
    { label: "TOTAL PAID", value: formatRs(paidAmount), color: COLOR_EMERALD },
    {
      label: "BALANCE DUE",
      value: formatRs(balanceDue),
      color: balanceDue > 0 ? COLOR_ROSE : COLOR_EMERALD,
    },
  ];

  summaryBoxes.forEach((box, idx) => {
    const bx = margin + 14 + idx * (boxW + boxGap);
    pdf.fillRect(bx, y, boxW, 48, COLOR_SLATE_100);
    pdf.strokeRect(bx, y, boxW, 48, COLOR_BORDER, 0.8);
    pdf.drawText(box.label, bx + boxW / 2, y + 17, {
      font: "F2",
      size: 7.5,
      color: COLOR_SLATE_600,
      align: "center",
    });
    pdf.drawText(box.value, bx + boxW / 2, y + 36, {
      font: "F2",
      size: 11.5,
      color: box.color,
      align: "center",
    });
  });

  // Footer & Authorized Signature
  const footerY = cardStartY + 510 + extraHeight;
  pdf.drawLine(margin + 14, footerY - 22, margin + contentW - 14, footerY - 22, COLOR_BORDER, 0.7);
  pdf.drawText("System Verified Official Receipt", margin + 16, footerY - 4, {
    font: "F2",
    size: 9,
    color: COLOR_SLATE_900,
  });
  pdf.drawText(
    showIitBreakdown
      ? `Recorded By: ${payment.recordedBy || "Principal Office"}  |  School Fee: ${formatRs(totalFee)}  |  IIT Fee: ${formatRs(effectiveIitFee)}  |  Concession: ${formatRs(concession)}`
      : `Recorded By: ${payment.recordedBy || "Principal Office"}  |  Total Fee: ${formatRs(totalFee)}  |  Concession: ${formatRs(concession)}`,
    margin + 16,
    footerY + 12,
    {
      font: "F1",
      size: 8.5,
      color: COLOR_SLATE_600,
      maxWidth: 345,
    }
  );

  pdf.drawLine(margin + contentW - 140, footerY + 2, margin + contentW - 16, footerY + 2, COLOR_SLATE_400, 0.8);
  pdf.drawText("AUTHORIZED SIGNATORY", margin + contentW - 78, footerY + 14, {
    font: "F2",
    size: 8,
    color: COLOR_GREEN,
    align: "center",
  });

  const pdfBytes = pdf.buildPdfBytes();
  return deliverPdfBytes(
    pdfBytes,
    `VBHS_Receipt_${payment.receiptNo}`,
    `Fee Receipt ${payment.receiptNo}`
  );
}

export function buildProgressCardFilename(
  student: ErpStudentProgressResponse["student"],
  examCard: ErpProgressExamCard
): string {
  const cleanPart = (raw: string, fallback: string, stripSpaces = false) => {
    const source = stripSpaces ? raw.replace(/\s+/g, "") : raw;
    const cleaned = source
      .trim()
      .replace(/[^A-Za-z0-9-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return cleaned || fallback;
  };
  const namePart = cleanPart(String(student.studentName || ""), "Student");
  const classPart = cleanPart(String(student.grade || ""), "Class", true);
  const secPart = cleanPart(String(student.section || "A").toUpperCase(), "A", true);
  const examPart = cleanPart(String(examCard.examName || ""), "Exam");
  return `${namePart}_${classPart}_${secPart}_${examPart}.pdf`;
}

export function buildProgressCardPdfBytes(input: ProgressCardPdfInput): Uint8Array {
  const { student, examCard } = input;
  const isSa =
    examCard.examName.trim().toUpperCase().startsWith("SA") ||
    examCard.subjects.some((s) => s.hasInternals);

  const pdf = new PdfCanvas();
  const margin = 36;
  const contentW = PAGE_W - margin * 2;
  let y = drawSchoolHeader(pdf, "OFFICIAL STUDENT PROGRESS CARD");

  // Student Info Strip
  pdf.fillRect(margin, y, contentW, 66, COLOR_CREAM);
  pdf.strokeRect(margin, y, contentW, 66, COLOR_AMBER_BORDER, 0.9);

  pdf.drawText("STUDENT NAME", margin + 14, y + 16, {
    font: "F2",
    size: 7.5,
    color: COLOR_SLATE_600,
  });
  pdf.drawText(student.studentName || "-", margin + 14, y + 29, {
    font: "F2",
    size: 11,
    color: COLOR_SLATE_900,
    maxWidth: 250,
  });

  pdf.drawText("ADMISSION NO.", margin + contentW - 14, y + 16, {
    font: "F2",
    size: 7.5,
    color: COLOR_SLATE_600,
    align: "right",
  });
  pdf.drawText(student.admissionNo || "-", margin + contentW - 14, y + 29, {
    font: "F3",
    size: 10.5,
    color: COLOR_GREEN,
    align: "right",
  });

  pdf.drawText(
    `Class: ${student.grade || "-"} - Section ${student.section || "A"}   |   Roll No: ${student.rollNo || "-"}`,
    margin + 14,
    y + 52,
    {
      font: "F1",
      size: 9.5,
      color: COLOR_SLATE_900,
      maxWidth: 320,
    }
  );
  pdf.drawText(`EXAMINATION: ${examCard.examName}`, margin + contentW - 14, y + 52, {
    font: "F2",
    size: 10,
    color: COLOR_GREEN,
    align: "right",
  });

  y += 82;

  // Marks Table Header
  const headerH = 26;
  pdf.fillRect(margin, y, contentW, headerH, COLOR_GREEN);

  if (isSa) {
    // Columns within contentW (523): Subject(163), Exam(80), Int(75), Total(85), %(60), Grade(60)
    const cSubj = margin + 10;
    const cExam = margin + 235;
    const cInt = margin + 310;
    const cTot = margin + 395;
    const cPct = margin + 455;
    const cGrd = margin + 493;

    pdf.drawText("SUBJECT", cSubj, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE });
    pdf.drawText("EXAM", cExam, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("INT.", cInt, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("TOTAL", cTot, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("%", cPct, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("GRADE", cGrd, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "center" });

    y += headerH;
    const rowH = 26;

    examCard.subjects.forEach((row, idx) => {
      pdf.fillRect(margin, y, contentW, rowH, idx % 2 === 0 ? COLOR_WHITE : COLOR_SLATE_100);
      pdf.strokeRect(margin, y, contentW, rowH, COLOR_BORDER, 0.5);

      const examTxt = row.absent
        ? "AB"
        : `${row.examScore ?? row.score ?? 0}/${row.examMax}`;
      const intTxt = !row.hasInternals
        ? "-"
        : row.absent
          ? "AB"
          : `${row.internalScore ?? 0}/${row.internalMax}`;
      const totTxt = row.absent ? "AB" : `${row.score ?? 0}/${row.maxMarks}`;
      const pctTxt = row.absent ? "-" : `${row.percentage}%`;

      pdf.drawText(row.subject, cSubj, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: COLOR_SLATE_900,
        maxWidth: 150,
      });
      pdf.drawText(examTxt, cExam, y + 16.5, {
        font: "F1",
        size: 9.5,
        color: COLOR_SLATE_900,
        align: "right",
      });
      pdf.drawText(intTxt, cInt, y + 16.5, {
        font: "F1",
        size: 9.5,
        color: COLOR_SLATE_600,
        align: "right",
      });
      pdf.drawText(totTxt, cTot, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: COLOR_SLATE_900,
        align: "right",
      });
      pdf.drawText(pctTxt, cPct, y + 16.5, {
        font: "F1",
        size: 9.5,
        color: COLOR_SLATE_600,
        align: "right",
      });
      pdf.drawText(row.grade, cGrd, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: row.grade === "E" ? COLOR_ROSE : row.grade === "AB" ? COLOR_AMBER_TEXT : COLOR_GREEN,
        align: "center",
      });

      y += rowH;
    });
  } else {
    // FA / non-internal columns: Subject(210), Score(90), Max(80), %(70), Grade(73)
    const cSubj = margin + 10;
    const cScore = margin + 295;
    const cMax = margin + 375;
    const cPct = margin + 450;
    const cGrd = margin + 490;

    pdf.drawText("SUBJECT", cSubj, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE });
    pdf.drawText("SCORE", cScore, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("MAX", cMax, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("%", cPct, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "right" });
    pdf.drawText("GRADE", cGrd, y + 16.5, { font: "F2", size: 8.5, color: COLOR_WHITE, align: "center" });

    y += headerH;
    const rowH = 26;

    examCard.subjects.forEach((row, idx) => {
      pdf.fillRect(margin, y, contentW, rowH, idx % 2 === 0 ? COLOR_WHITE : COLOR_SLATE_100);
      pdf.strokeRect(margin, y, contentW, rowH, COLOR_BORDER, 0.5);

      const scoreTxt = row.absent ? "AB" : String(row.score ?? "-");
      const pctTxt = row.absent ? "-" : `${row.percentage}%`;

      pdf.drawText(row.subject, cSubj, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: COLOR_SLATE_900,
        maxWidth: 195,
      });
      pdf.drawText(scoreTxt, cScore, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: COLOR_SLATE_900,
        align: "right",
      });
      pdf.drawText(String(row.maxMarks), cMax, y + 16.5, {
        font: "F1",
        size: 9.5,
        color: COLOR_SLATE_600,
        align: "right",
      });
      pdf.drawText(pctTxt, cPct, y + 16.5, {
        font: "F1",
        size: 9.5,
        color: COLOR_SLATE_600,
        align: "right",
      });
      pdf.drawText(row.grade, cGrd, y + 16.5, {
        font: "F2",
        size: 9.5,
        color: row.grade === "E" ? COLOR_ROSE : row.grade === "AB" ? COLOR_AMBER_TEXT : COLOR_GREEN,
        align: "center",
      });

      y += rowH;
    });
  }

  y += 18;

  // 4-Column Summary Strip
  const boxGap = 8;
  const boxW = (contentW - boxGap * 3) / 4;
  const isPass = examCard.resultStatus === "PASS";
  const summaryBoxes: Array<{
    label: string;
    value: string;
    bg: [number, number, number];
    fg: [number, number, number];
  }> = [
    {
      label: "TOTAL MARKS",
      value: `${examCard.totalObtained} / ${examCard.totalMax}`,
      bg: COLOR_SLATE_100,
      fg: COLOR_SLATE_900,
    },
    {
      label: "PERCENTAGE",
      value: `${examCard.percentage}%`,
      bg: COLOR_SLATE_100,
      fg: COLOR_GREEN,
    },
    {
      label: "OVERALL GRADE",
      value: examCard.overallGrade || "-",
      bg: COLOR_SLATE_100,
      fg: COLOR_GREEN,
    },
    {
      label: "RESULT STATUS",
      value: examCard.resultStatus,
      bg: isPass ? COLOR_EMERALD_BG : COLOR_AMBER_BG,
      fg: isPass ? COLOR_EMERALD : COLOR_AMBER_TEXT,
    },
  ];

  summaryBoxes.forEach((box, idx) => {
    const bx = margin + idx * (boxW + boxGap);
    pdf.fillRect(bx, y, boxW, 48, box.bg);
    pdf.strokeRect(bx, y, boxW, 48, COLOR_BORDER, 0.8);
    pdf.drawText(box.label, bx + boxW / 2, y + 17, {
      font: "F2",
      size: 7.5,
      color: COLOR_SLATE_600,
      align: "center",
    });
    pdf.drawText(box.value, bx + boxW / 2, y + 36, {
      font: "F2",
      size: box.value.length > 10 ? 8.5 : 11,
      color: box.fg,
      align: "center",
      maxWidth: boxW - 8,
    });
  });

  y += 68;

  // Grading scale legend
  pdf.drawText(
    "Grading Scale: A1 (91-100%) | A2 (81-90%) | B1 (71-80%) | B2 (61-70%) | C1 (51-60%) | C2 (41-50%) | D (35-40%) | E (<35%)",
    margin + contentW / 2,
    y,
    {
      font: "F1",
      size: 7.8,
      color: COLOR_SLATE_600,
      align: "center",
    }
  );

  // Signatures at bottom
  const sigY = Math.max(y + 62, 748);
  pdf.drawLine(margin + 10, sigY, margin + 150, sigY, COLOR_SLATE_400, 0.8);
  pdf.drawText("CLASS TEACHER", margin + 80, sigY + 13, {
    font: "F2",
    size: 8,
    color: COLOR_SLATE_600,
    align: "center",
  });

  pdf.drawLine(margin + contentW - 150, sigY, margin + contentW - 10, sigY, COLOR_SLATE_400, 0.8);
  pdf.drawText("PRINCIPAL", margin + contentW - 80, sigY + 13, {
    font: "F2",
    size: 8,
    color: COLOR_GREEN,
    align: "center",
  });

  return pdf.buildPdfBytes();
}

export async function buildProgressCardPdfBase64(
  input: ProgressCardPdfInput
): Promise<{ base64: string; filename: string }> {
  const pdfBytes = buildProgressCardPdfBytes(input);
  return {
    base64: bytesToBase64(pdfBytes),
    filename: buildProgressCardFilename(input.student, input.examCard),
  };
}

export async function downloadProgressCardPdf(
  input: ProgressCardPdfInput
): Promise<PdfDownloadResult> {
  const pdfBytes = buildProgressCardPdfBytes(input);
  const filename = buildProgressCardFilename(input.student, input.examCard);
  return deliverPdfBytes(
    pdfBytes,
    filename,
    `Progress Card - ${input.examCard.examName} (${input.student.studentName})`
  );
}

export interface AiReportPdfInput {
  title: string;
  subtitle?: string;
  summaryText: string;
  highlights?: Array<{ label: string; value: string }>;
  columns?: string[];
  rows?: string[][];
  generatedBy?: string;
}

function wrapPdfLines(text: string, maxWidth: number, fontSize: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (estimateTextWidth(candidate, fontSize, false) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function downloadAiReportPdf(
  input: AiReportPdfInput
): Promise<PdfDownloadResult> {
  const pdf = new PdfCanvas();
  const margin = 36;
  const contentW = PAGE_W - margin * 2;
  let y = drawSchoolHeader(pdf, input.subtitle || "ERP AI ASSISTANT REPORT");

  // Report title + summary strip
  const summaryLines = wrapPdfLines(input.summaryText, contentW - 24, 9.5).slice(0, 5);
  const stripH = 34 + summaryLines.length * 13;
  pdf.fillRect(margin, y, contentW, stripH, COLOR_CREAM);
  pdf.strokeRect(margin, y, contentW, stripH, COLOR_AMBER_BORDER, 0.8);

  pdf.drawText(input.title || "AI Data Summary", margin + 12, y + 18, {
    font: "F2",
    size: 10.5,
    color: COLOR_GREEN,
    maxWidth: contentW - 140,
  });
  pdf.drawText(
    new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
    margin + contentW - 12,
    y + 18,
    {
      font: "F1",
      size: 8.5,
      color: COLOR_SLATE_600,
      align: "right",
    }
  );
  summaryLines.forEach((line, idx) => {
    pdf.drawText(line, margin + 12, y + 34 + idx * 13, {
      font: "F1",
      size: 9.2,
      color: COLOR_SLATE_900,
      maxWidth: contentW - 24,
    });
  });

  y += stripH + 14;

  // KPI Highlight Boxes (up to 4)
  const highlights = (input.highlights || []).slice(0, 4);
  if (highlights.length > 0) {
    const gap = 8;
    const boxW = (contentW - gap * (highlights.length - 1)) / highlights.length;
    highlights.forEach((hl, idx) => {
      const bx = margin + idx * (boxW + gap);
      pdf.fillRect(bx, y, boxW, 42, COLOR_SLATE_100);
      pdf.strokeRect(bx, y, boxW, 42, COLOR_BORDER, 0.7);
      pdf.drawText(hl.label.toUpperCase(), bx + boxW / 2, y + 15, {
        font: "F2",
        size: 7,
        color: COLOR_SLATE_600,
        align: "center",
        maxWidth: boxW - 8,
      });
      pdf.drawText(hl.value, bx + boxW / 2, y + 32, {
        font: "F2",
        size: 10,
        color: COLOR_GREEN,
        align: "center",
        maxWidth: boxW - 8,
      });
    });
    y += 56;
  }

  // Table
  const columns = input.columns || [];
  const allRows = input.rows || [];
  if (columns.length > 0 && allRows.length > 0) {
    const maxRowsFit = Math.max(1, Math.floor((PAGE_H - 72 - y) / 22));
    const displayRows = allRows.slice(0, maxRowsFit);
    const colW = contentW / columns.length;

    const headerH = 24;
    pdf.fillRect(margin, y, contentW, headerH, COLOR_GREEN);
    columns.forEach((col, cIdx) => {
      pdf.drawText(col.toUpperCase(), margin + cIdx * colW + 6, y + 15, {
        font: "F2",
        size: 7.5,
        color: COLOR_WHITE,
        maxWidth: colW - 10,
      });
    });
    y += headerH;

    const rowH = 21;
    displayRows.forEach((row, rIdx) => {
      pdf.fillRect(margin, y, contentW, rowH, rIdx % 2 === 0 ? COLOR_WHITE : COLOR_SLATE_100);
      pdf.strokeRect(margin, y, contentW, rowH, COLOR_BORDER, 0.5);
      columns.forEach((_, cIdx) => {
        const cellVal = String(row[cIdx] ?? "");
        pdf.drawText(cellVal, margin + cIdx * colW + 6, y + 14, {
          font: cIdx === 0 ? "F2" : "F1",
          size: 8.2,
          color: COLOR_SLATE_900,
          maxWidth: colW - 10,
        });
      });
      y += rowH;
    });

    if (allRows.length > displayRows.length) {
      y += 14;
      pdf.drawText(
        `Showing first ${displayRows.length} of ${allRows.length} rows. Use Export CSV in the AI Assistant for the complete table.`,
        margin,
        y,
        {
          font: "F1",
          size: 8,
          color: COLOR_SLATE_600,
          maxWidth: contentW,
        }
      );
    }
  }

  // Footer
  pdf.drawLine(margin, PAGE_H - 48, PAGE_W - margin, PAGE_H - 48, COLOR_BORDER, 0.7);
  pdf.drawText(
    `Generated by ${input.generatedBy || "VBHS ERP AI Assistant"}  |  Vijaya Bharathi EM High School`,
    margin,
    PAGE_H - 32,
    {
      font: "F1",
      size: 8,
      color: COLOR_SLATE_600,
    }
  );

  const stamp = new Date().toISOString().slice(0, 10);
  return deliverPdfBytes(
    pdf.buildPdfBytes(),
    `VBHS_AI_Report_${stamp}`,
    input.title || "ERP AI Report"
  );
}
