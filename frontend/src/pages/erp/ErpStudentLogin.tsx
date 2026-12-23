import React, { useState } from "react";
import { useLocation } from "wouter";
import { IdCard, Calendar, AlertCircle, Loader2 } from "lucide-react";
import {
  LeapCaptchaRow,
  LeapLoginScaffold,
  useNumberCaptcha,
} from "@/components/LeapCaptchaRow";
import { erpLoginParent } from "@/lib/erpApi";

export default function ErpStudentLogin() {
  const [, setLocation] = useLocation();
  const [admissionNo, setAdmissionNo] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const captcha = useNumberCaptcha();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (!admissionNo.trim() || !birthDate.trim()) {
      setErrorMsg("Please enter both Admission No. and Date of Birth.");
      return;
    }

    if (!captcha.verify()) {
      setErrorMsg("Incorrect captcha answer. Please try again.");
      captcha.refresh();
      return;
    }

    setIsLoading(true);
    try {
      await erpLoginParent(admissionNo, birthDate);
      setLocation("/home");
    } catch (err: any) {
      setErrorMsg(err.message || "Admission Number and Date of Birth do not match our records.");
      captcha.refresh();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LeapLoginScaffold subtitle="Student & Parent Login">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="text-center pb-1">
          <h2 className="font-serif text-lg font-bold text-[#244B3C]">STUDENT LOGIN</h2>
          <p className="text-[11px] text-slate-500">
            Verify with Admission No. &amp; Date of Birth
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <IdCard className="w-3.5 h-3.5 text-[#244B3C]" />
            Admission No.
          </label>
          <input
            type="text"
            required
            value={admissionNo}
            onChange={(e) => setAdmissionNo(e.target.value)}
            placeholder="Enter Admission No."
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 uppercase outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#244B3C]" />
            Date of Birth
          </label>
          <input
            type="date"
            required
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none"
          />
        </div>

        <LeapCaptchaRow
          challenge={captcha.challenge}
          value={captcha.input}
          onChange={captcha.setInput}
          onRefresh={captcha.refresh}
        />

        <button
          type="submit"
          disabled={isLoading}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-[#244B3C] to-[#1d4ed8] hover:opacity-95 text-white font-bold text-sm tracking-wider uppercase shadow-md flex items-center justify-center gap-2 transition-opacity disabled:opacity-60"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>SIGNING IN...</span>
            </>
          ) : (
            <span>LOGIN</span>
          )}
        </button>
      </form>
    </LeapLoginScaffold>
  );
}
