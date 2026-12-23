import React, { useState } from "react";
import { Download, Printer, X, CheckCircle2, Loader2, Pencil, Trash2 } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";
import { ErpFeePayment, isIitEligible } from "@/lib/erpApi";
import { downloadFeeReceiptPdf } from "@/lib/pdfGenerator";
import { useToast } from "@/hooks/use-toast";

export interface ReceiptStudentInfo {
  admissionNo: string;
  studentName: string;
  grade: string;
  section: string;
  rollNo?: string;
  guardianName?: string;
  isIit?: boolean;
}

interface FeeReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  payment: ErpFeePayment | null;
  student: ReceiptStudentInfo | null;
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
  canEditReceipts?: boolean;
  onEditReceipt?: (payment: ErpFeePayment) => void;
  onDeleteReceipt?: (payment: ErpFeePayment) => void;
}

function formatINR(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function FeeReceiptModal({
  isOpen,
  onClose,
  payment,
  student,
  isIit,
  totalFee,
  iitFee = 0,
  concession,
  netFee,
  paidAmount,
  balanceDue,
  regularPaid,
  regularBalanceDue,
  iitPaid,
  iitBalanceDue,
  canEditReceipts = false,
  onEditReceipt,
  onDeleteReceipt,
}: FeeReceiptModalProps) {
  const { toast } = useToast();
  const [isExporting, setIsExporting] = useState(false);

  if (!isOpen || !payment || !student) return null;

  const effectiveIsIit = student.grade
    ? isIitEligible(student.grade, student.section)
    : Boolean(isIit ?? student.isIit);
  const effectiveIitFee = effectiveIsIit ? Math.max(0, Number(iitFee || 0)) : 0;
  const showIitBreakdown = effectiveIsIit && effectiveIitFee > 0;
  const netPayable =
    netFee !== undefined
      ? netFee
      : Math.max(0, totalFee + effectiveIitFee - concession);

  const handleDownloadPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await downloadFeeReceiptPdf({
        payment,
        student,
        isIit: effectiveIsIit,
        totalFee,
        iitFee: effectiveIitFee,
        concession,
        netFee: netPayable,
        paidAmount,
        balanceDue,
        regularPaid,
        regularBalanceDue,
        iitPaid,
        iitBalanceDue,
      });
      if (res.method === "share") {
        toast({
          title: "PDF Receipt Ready",
          description: `Opened share / save sheet for ${res.filename}.`,
        });
      } else if (res.method === "download") {
        toast({
          title: "PDF Downloaded",
          description: `Saved ${res.filename}.`,
        });
      }
    } catch (err) {
      toast({
        title: "PDF Export Failed",
        description:
          err instanceof Error ? err.message : "Could not generate receipt PDF.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-auto print:shadow-none print:border-slate-400">
        {/* Top Action Bar (Hidden on Print) */}
        <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between print:hidden">
          <span className="text-xs font-bold tracking-wide uppercase">
            Digital Fee Receipt
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
            aria-label="Close receipt"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-5 bg-[#FDF6EC]/50 space-y-4">
          {/* School Header */}
          <div className="flex items-center gap-3 pb-3 border-b-2 border-[#244B3C]/20">
            <img
              src={schoolLogo}
              alt="VBHS Crest"
              className="w-12 h-12 rounded-full object-cover border-2 border-[#244B3C] shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-serif font-bold text-sm sm:text-base text-[#244B3C] leading-tight">
                Vijaya Bharathi English Medium High School
              </h2>
              <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                Madanapalle • Official Fee Payment Receipt
              </p>
            </div>
          </div>

          {/* Receipt Number & Date Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Receipt No.
              </p>
              <p className="font-mono font-bold text-[#244B3C] mt-0.5">
                {payment.receiptNo}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Date
              </p>
              <p className="font-bold text-slate-900 mt-0.5">{payment.date}</p>
            </div>
          </div>

          {/* Student Details */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Student Name</span>
              <span className="font-bold text-slate-900 text-right">
                {student.studentName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Admission No.</span>
              <span className="font-mono font-bold text-slate-900">
                {student.admissionNo}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Class &amp; Section</span>
              <span className="font-semibold text-slate-800">
                {student.grade} – Section {student.section}
              </span>
            </div>
            {student.guardianName && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Parent / Guardian</span>
                <span className="font-medium text-slate-800 text-right">
                  {student.guardianName}
                </span>
              </div>
            )}
          </div>

          {/* Payment Details Table */}
          <div className="bg-white border border-emerald-200 rounded-xl overflow-hidden">
            <div className="bg-emerald-50 px-3.5 py-2 border-b border-emerald-100 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Payment Details
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                <CheckCircle2 className="w-3 h-3" /> PAID
              </span>
            </div>
            <div className="p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Fee Head</span>
                <span className="font-bold text-slate-900">{payment.feeHead}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Payment Mode</span>
                <span className="font-semibold text-slate-800">
                  {payment.paymentMode}
                </span>
              </div>
              {payment.remarks && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Remarks</span>
                  <span className="text-slate-700 text-right">{payment.remarks}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className="font-bold text-slate-800">Amount Paid</span>
                <span className="text-lg font-extrabold text-emerald-700">
                  {formatINR(payment.amount)}
                </span>
              </div>
            </div>
          </div>

          {/* Separate School Fee & IIT Fee Breakdown (Class 6-9 Sec D with IIT Fee > 0) */}
          {showIitBreakdown && (
            <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-2 text-[11px]">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#244B3C]">
                Fee Breakdown
              </p>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-700">School Fee</span>
                  {regularPaid !== undefined && regularBalanceDue !== undefined && (
                    <span className="text-[10px] text-slate-500 ml-1.5">
                      (Paid {formatINR(regularPaid)} • Due {formatINR(regularBalanceDue)})
                    </span>
                  )}
                </div>
                <span className="font-bold text-slate-900">{formatINR(totalFee)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <div>
                  <span className="font-semibold text-amber-800">IIT Fee</span>
                  {iitPaid !== undefined && iitBalanceDue !== undefined && (
                    <span className="text-[10px] text-slate-500 ml-1.5">
                      (Paid {formatINR(iitPaid)} • Due {formatINR(iitBalanceDue)})
                    </span>
                  )}
                </div>
                <span className="font-bold text-amber-800">
                  {formatINR(effectiveIitFee)}
                </span>
              </div>
              {concession > 0 && (
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-emerald-700">
                  <span className="font-semibold">Concession</span>
                  <span className="font-bold">-{formatINR(concession)}</span>
                </div>
              )}
            </div>
          )}

          {/* Ledger Balance Snapshot */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-3 gap-2 text-center text-[11px]">
            <div>
              <p className="text-slate-500">Net Fee</p>
              <p className="font-bold text-slate-900 mt-0.5">
                {formatINR(netPayable)}
              </p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-slate-500">Total Paid</p>
              <p className="font-bold text-emerald-700 mt-0.5">
                {formatINR(paidAmount)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Balance Due</p>
              <p
                className={`font-bold mt-0.5 ${
                  balanceDue > 0 ? "text-rose-600" : "text-emerald-700"
                }`}
              >
                {formatINR(balanceDue)}
              </p>
            </div>
          </div>

          {/* Authorized Signature */}
          <div className="pt-3 flex items-end justify-between text-[11px] text-slate-600 border-t border-dashed border-slate-300">
            <div>
              <p className="font-semibold text-slate-700">System Verified Receipt</p>
              <p className="text-[10px] text-slate-500">
                Recorded by: {payment.recordedBy || "Principal Office"}
              </p>
            </div>
            <div className="text-right">
              <div className="w-28 border-b border-slate-400 mb-1" />
              <p className="font-bold text-[#244B3C] text-[10px] uppercase tracking-wider">
                Authorized Signatory
              </p>
            </div>
          </div>
        </div>

        {/* Print & Download Controls */}
        <div className="p-4 bg-white border-t border-slate-200 space-y-2 print:hidden">
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={handleDownloadPdf}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download PDF Receipt</span>
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleDownloadPdf}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#FDF6EC] border border-amber-300 text-[#244B3C] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-50 disabled:opacity-60"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Share PDF</span>
            </button>
          </div>
          {canEditReceipts && (onEditReceipt || onDeleteReceipt) && (
            <div className="flex gap-2">
              {onEditReceipt && (
                <button
                  type="button"
                  onClick={() => onEditReceipt(payment)}
                  className="flex-1 py-2 px-3 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#244B3C]" />
                  <span>Edit Receipt</span>
                </button>
              )}
              {onDeleteReceipt && (
                <button
                  type="button"
                  onClick={() => onDeleteReceipt(payment)}
                  className="flex-1 py-2 px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Receipt</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
