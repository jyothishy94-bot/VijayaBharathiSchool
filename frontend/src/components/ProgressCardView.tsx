import React, { useState } from "react";
import { Download, Loader2, MessageCircle, Printer } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";
import {
  ErpProgressExamCard,
  ErpStudentProgressResponse,
} from "@/lib/erpApi";
import { downloadProgressCardPdf } from "@/lib/pdfGenerator";

export function getGradeBadgeStyle(grade: string): string {
  if (grade === "AB") return "bg-amber-100 text-amber-800 border-amber-300";
  if (grade === "E") return "bg-rose-100 text-rose-800 border-rose-300";
  if (grade === "A1" || grade === "A2")
    return "bg-emerald-100 text-emerald-800 border-emerald-300";
  if (grade === "B1" || grade === "B2")
    return "bg-sky-100 text-sky-800 border-sky-300";
  if (grade === "C1" || grade === "C2" || grade === "D")
    return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function isSummativeExamCard(examCard: ErpProgressExamCard): boolean {
  return (
    examCard.examName.trim().toUpperCase().startsWith("SA") ||
    examCard.subjects.some((row) => row.hasInternals)
  );
}

interface ProgressCardViewProps {
  student: ErpStudentProgressResponse["student"];
  examCard: ErpProgressExamCard;
  compactHeaderActionOnly?: boolean;
  onExportMessage?: (msg: string) => void;
  onSendWhatsApp?: () => void;
}

export function ProgressCardView({
  student,
  examCard,
  compactHeaderActionOnly = false,
  onExportMessage,
  onSendWhatsApp,
}: ProgressCardViewProps) {
  const [isExporting, setIsExporting] = useState(false);
  const isSa = isSummativeExamCard(examCard);

  const handleExportPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await downloadProgressCardPdf({ student, examCard });
      if (res.method === "share") {
        onExportMessage?.(`Opened share / save sheet for ${res.filename}.`);
      } else if (res.method === "download") {
        onExportMessage?.(`Downloaded ${res.filename}.`);
      }
    } catch (err) {
      onExportMessage?.(
        err instanceof Error ? err.message : "Could not generate Progress Card PDF."
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Official Header with Crest */}
      <div className="bg-[#FDF6EC] px-4 py-4 border-b-2 border-[#244B3C]/20 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={schoolLogo}
              alt="VBHS Crest"
              className="w-11 h-11 rounded-full object-cover border-2 border-[#244B3C] shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-serif font-bold text-sm sm:text-base text-[#244B3C] leading-tight">
                Vijaya Bharathi English Medium High School
              </h2>
              <p className="text-[11px] text-slate-600 font-medium">
                Madanapalle • Official Student Progress Card
              </p>
            </div>
          </div>
          {compactHeaderActionOnly && (
            <div className="flex items-center gap-1.5 print:hidden shrink-0">
              {onSendWhatsApp && (
                <button
                  type="button"
                  onClick={onSendWhatsApp}
                  className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0"
                  aria-label="Send Progress Card on WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
              )}
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportPdf}
                className="px-3 py-1.5 rounded-xl bg-[#244B3C] text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                aria-label="Download Progress Card PDF"
              >
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>PDF</span>
              </button>
            </div>
          )}
        </div>

        <div className="bg-white border border-amber-200/80 rounded-xl p-3 grid grid-cols-2 gap-2 text-xs">
          <div>
            <p className="text-[10px] text-slate-500 uppercase font-semibold">
              Student Name
            </p>
            <p className="font-bold text-slate-900 mt-0.5 truncate">
              {student.studentName}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-slate-500 uppercase font-semibold">
              Admission No.
            </p>
            <p className="font-mono font-bold text-[#244B3C] mt-0.5">
              {student.admissionNo}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500 uppercase font-semibold">
              Class &amp; Section
            </p>
            <p className="font-semibold text-slate-800 mt-0.5">
              {student.grade} – Section {student.section}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-slate-500 uppercase font-semibold">
              Examination
            </p>
            <p className="font-extrabold text-[#244B3C] mt-0.5">
              {examCard.examName}
            </p>
          </div>
        </div>
      </div>

      {/* Marks Table (FA vs SA layout) */}
      <div className="p-4 space-y-4">
        <div className="border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#244B3C] text-white text-[11px] uppercase">
              {isSa ? (
                <tr>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-2 text-right">Exam</th>
                  <th className="py-2.5 px-2 text-right">Int.</th>
                  <th className="py-2.5 px-2 text-right">Total</th>
                  <th className="py-2.5 px-2 text-right">%</th>
                  <th className="py-2.5 px-2.5 text-center">Grade</th>
                </tr>
              ) : (
                <tr>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-2 text-right">Score</th>
                  <th className="py-2.5 px-2 text-right">Max</th>
                  <th className="py-2.5 px-2 text-right">%</th>
                  <th className="py-2.5 px-3 text-center">Grade</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {examCard.subjects.map((row) => (
                <tr key={row.subject} className="bg-white">
                  <td className="py-2.5 px-3 font-semibold text-slate-900">
                    {row.subject}
                  </td>
                  {isSa ? (
                    <>
                      <td className="py-2.5 px-2 text-right font-semibold text-slate-800 whitespace-nowrap">
                        {row.absent ? (
                          "AB"
                        ) : (
                          <>
                            {row.examScore ?? row.score}
                            <span className="text-[10px] text-slate-400">
                              /{row.examMax}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold text-slate-700 whitespace-nowrap">
                        {!row.hasInternals ? (
                          "—"
                        ) : row.absent ? (
                          "AB"
                        ) : (
                          <>
                            {row.internalScore ?? 0}
                            <span className="text-[10px] text-slate-400">
                              /{row.internalMax}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-slate-900 whitespace-nowrap">
                        {row.absent ? (
                          "AB"
                        ) : (
                          <>
                            {row.score}
                            <span className="text-[10px] text-slate-400 font-normal">
                              /{row.maxMarks}
                            </span>
                          </>
                        )}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-2.5 px-2 text-right font-bold text-slate-900">
                        {row.absent ? "AB" : row.score}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-500">
                        {row.maxMarks}
                      </td>
                    </>
                  )}
                  <td className="py-2.5 px-2 text-right text-slate-700">
                    {row.absent ? "—" : `${row.percentage}%`}
                  </td>
                  <td className="py-2.5 px-2.5 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold ${getGradeBadgeStyle(
                        row.grade
                      )}`}
                    >
                      {row.grade}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Summary Footer */}
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
          <div>
            <p className="text-[10px] font-semibold uppercase text-slate-500">
              Total
            </p>
            <p className="font-extrabold text-slate-900 mt-0.5">
              {examCard.totalObtained} / {examCard.totalMax}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-slate-500">
              Percentage
            </p>
            <p className="font-extrabold text-[#244B3C] mt-0.5">
              {examCard.percentage}%
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-slate-500">
              Overall Grade
            </p>
            <p className="font-extrabold text-[#244B3C] mt-0.5">
              {examCard.overallGrade}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase text-slate-500">
              Result Status
            </p>
            <span
              className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                examCard.resultStatus === "PASS"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {examCard.resultStatus}
            </span>
          </div>
        </div>

        {compactHeaderActionOnly && onSendWhatsApp && (
          <div className="sm:hidden pt-1 print:hidden">
            <button
              type="button"
              onClick={onSendWhatsApp}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Send on WhatsApp</span>
            </button>
          </div>
        )}

        {!compactHeaderActionOnly && (
          <div className="flex flex-col sm:flex-row gap-2 pt-1 print:hidden">
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExportPdf}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download PDF Progress Card</span>
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExportPdf}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#FDF6EC] border border-amber-300 text-[#244B3C] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-50 disabled:opacity-60"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Share PDF</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
