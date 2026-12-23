import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  CheckCircle2,
  IndianRupee,
  Loader2,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { FeeReceiptModal } from "@/components/FeeReceiptModal";
import {
  ErpFeePayment,
  ErpStudentFeesResponse,
  ErpUser,
  fetchStudentFees,
  getStoredErpToken,
  getStoredErpUser,
  isIitEligible,
} from "@/lib/erpApi";

function formatINR(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default function ErpStudentFees() {
  const [, setLocation] = useLocation();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const [feeData, setFeeData] = useState<ErpStudentFeesResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [selectedReceipt, setSelectedReceipt] = useState<ErpFeePayment | null>(
    null
  );

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role !== "parent" || !user.admissionNo) {
      setLocation("/fees");
    }
  }, [user, setLocation]);

  const loadStudentFees = useCallback(async () => {
    if (!user?.admissionNo) return;
    setIsLoading(true);
    setErrorMsg("");
    try {
      const data = await fetchStudentFees(user.admissionNo);
      setFeeData(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load fee ledger."
      );
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadStudentFees();
  }, [loadStudentFees]);

  if (!user || user.role !== "parent") return null;

  const isIit = Boolean(
    feeData?.isIit ?? isIitEligible(user.grade, user.section)
  );
  const totalFee = feeData?.totalFee || 0;
  const iitFee = isIit ? feeData?.iitFee || 0 : 0;
  const concession = feeData?.concession || 0;
  const netFee = feeData?.netFee ?? Math.max(0, totalFee + iitFee - concession);
  const paidAmount = feeData?.paidAmount || 0;
  const balanceDue = feeData?.balanceDue || 0;
  const regularPaid = feeData?.regularPaid ?? paidAmount;
  const regularBalanceDue =
    feeData?.regularBalanceDue ??
    Math.max(0, Math.max(0, totalFee - concession) - regularPaid);
  const iitPaid = feeData?.iitPaid ?? 0;
  const iitBalanceDue = feeData?.iitBalanceDue ?? Math.max(0, iitFee - iitPaid);
  const showIitBreakdown = isIit && iitFee > 0;
  const payments = feeData?.payments || [];

  return (
    <ErpLayout user={user} title="Fee Ledger" showBack>
      {/* Top Student Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Student Fee Account
          </p>
          <h2 className="font-serif font-bold text-lg text-[#244B3C] leading-tight">
            {user.name}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {user.admissionNo} • {user.grade} – Section {user.section}
          </p>
        </div>
        <button
          type="button"
          onClick={loadStudentFees}
          disabled={isLoading}
          className="w-9 h-9 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] flex items-center justify-center shrink-0"
          aria-label="Refresh fee ledger"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading fee details...</span>
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-[#FFF5EB] border border-amber-200/80 rounded-2xl p-3.5 text-center shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Total Fee
              </p>
              <p className="text-base font-extrabold text-slate-900 mt-1">
                {formatINR(netFee)}
              </p>
              {concession > 0 && (
                <p className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                  -{formatINR(concession)} conc.
                </p>
              )}
            </div>

            <div className="bg-[#E6EBD8] border border-emerald-200 rounded-2xl p-3.5 text-center shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Paid Amount
              </p>
              <p className="text-base font-extrabold text-emerald-800 mt-1">
                {formatINR(paidAmount)}
              </p>
            </div>

            <div
              className={`rounded-2xl p-3.5 text-center shadow-sm border ${
                balanceDue > 0
                  ? "bg-[#FDE8E8] border-rose-200"
                  : "bg-[#F0FDF4] border-emerald-200"
              }`}
            >
              <p
                className={`text-[10px] font-bold uppercase tracking-wider ${
                  balanceDue > 0 ? "text-rose-700" : "text-emerald-700"
                }`}
              >
                Balance Due
              </p>
              <p
                className={`text-base font-extrabold mt-1 ${
                  balanceDue > 0 ? "text-rose-700" : "text-emerald-700"
                }`}
              >
                {formatINR(balanceDue)}
              </p>
            </div>
          </div>

          {showIitBreakdown && (
            <div className="bg-white border border-amber-200 rounded-2xl p-4 shadow-sm space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-serif font-bold text-sm text-[#244B3C]">
                  Fee Breakdown
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  IIT
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5">
                <div className="text-left">
                  <p className="text-[10px] text-slate-500 font-semibold uppercase">
                    School Fee
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {formatINR(totalFee)}
                  </p>
                </div>
                <div className="border-x border-slate-200">
                  <p className="text-[10px] text-emerald-700 font-semibold uppercase">
                    Paid
                  </p>
                  <p className="font-bold text-emerald-700 mt-0.5">
                    {formatINR(regularPaid)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-rose-600 font-semibold uppercase">
                    Due
                  </p>
                  <p
                    className={`font-bold mt-0.5 ${
                      regularBalanceDue > 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatINR(regularBalanceDue)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center bg-[#FDF6EC] border border-amber-200/80 rounded-xl p-2.5">
                <div className="text-left">
                  <p className="text-[10px] text-amber-800 font-semibold uppercase">
                    IIT Fee
                  </p>
                  <p className="font-bold text-amber-900 mt-0.5">
                    {formatINR(iitFee)}
                  </p>
                </div>
                <div className="border-x border-amber-200/80">
                  <p className="text-[10px] text-emerald-700 font-semibold uppercase">
                    Paid
                  </p>
                  <p className="font-bold text-emerald-700 mt-0.5">
                    {formatINR(iitPaid)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-rose-600 font-semibold uppercase">
                    Due
                  </p>
                  <p
                    className={`font-bold mt-0.5 ${
                      iitBalanceDue > 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatINR(iitBalanceDue)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {netFee > 0 && balanceDue === 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-800 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>All assigned school fees for the current year are paid.</span>
            </div>
          )}

          {/* Receipts List */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#244B3C]" />
                <h3 className="font-serif font-bold text-sm text-slate-900">
                  Payment Receipts
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {payments.length} receipt{payments.length === 1 ? "" : "s"}
              </span>
            </div>

            {payments.length === 0 ? (
              <div className="text-center py-6 space-y-2">
                <IndianRupee className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">
                  No Fee Receipts Recorded Yet
                </p>
                <p className="text-[11px] text-slate-500">
                  Receipts appear here automatically once fee payments are recorded by the school office.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {payments.map((pay) => (
                  <div
                    key={pay.receiptNo}
                    className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-[#244B3C]">
                        {pay.receiptNo}
                      </p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {pay.feeHead}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {pay.date} • {pay.paymentMode}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1.5">
                      <p className="font-extrabold text-sm text-emerald-700">
                        {formatINR(pay.amount)}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(pay)}
                        className="px-3 py-1.5 rounded-xl bg-[#244B3C] text-white text-[11px] font-bold hover:opacity-95"
                      >
                        View Receipt
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Printable Digital Receipt Modal */}
      <FeeReceiptModal
        isOpen={Boolean(selectedReceipt)}
        onClose={() => setSelectedReceipt(null)}
        payment={selectedReceipt}
        student={
          feeData?.student || {
            admissionNo: user.admissionNo || "",
            studentName: user.name,
            grade: user.grade || "",
            section: user.section || "A",
            isIit,
          }
        }
        isIit={isIit}
        totalFee={totalFee}
        iitFee={iitFee}
        concession={concession}
        netFee={netFee}
        paidAmount={paidAmount}
        balanceDue={balanceDue}
        regularPaid={regularPaid}
        regularBalanceDue={regularBalanceDue}
        iitPaid={iitPaid}
        iitBalanceDue={iitBalanceDue}
      />
    </ErpLayout>
  );
}
