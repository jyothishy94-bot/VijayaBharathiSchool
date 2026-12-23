import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Loader2,
  Sun,
  XCircle,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import {
  AttendanceStats,
  ErpUser,
  fetchStudentAttendance,
  getStoredErpToken,
  getStoredErpUser,
  StudentAttendanceResponse,
} from "@/lib/erpApi";

const getCurrentMonthIso = () => new Date().toLocaleDateString("en-CA").slice(0, 7);

const formatFullDate = (dateStr: string) => {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const EMPTY_STATS: AttendanceStats = {
  workingDays: 0,
  present: 0,
  absent: 0,
  holidays: 0,
  percentage: 0,
};

export default function ErpStudentAttendance() {
  const [, setLocation] = useLocation();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const [periodMode, setPeriodMode] = useState<"year" | "month">("year");
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthIso);
  const [data, setData] = useState<StudentAttendanceResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role !== "parent") {
      setLocation("/attendance");
    }
  }, [user, setLocation]);

  useEffect(() => {
    if (!user || user.role !== "parent" || !user.admissionNo) return;
    let active = true;
    const load = async () => {
      setIsLoading(true);
      setErrorMsg("");
      try {
        const res = await fetchStudentAttendance(user.admissionNo, selectedMonth);
        if (active) setData(res);
      } catch (err: any) {
        if (active) setErrorMsg(err.message || "Failed to load attendance.");
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [user, selectedMonth]);

  if (!user || user.role !== "parent") return null;

  const activeStats: AttendanceStats =
    periodMode === "year"
      ? data?.academicYear || EMPTY_STATS
      : data?.month || EMPTY_STATS;

  const recentLogs =
    periodMode === "month"
      ? (data?.recentLogs || []).filter((l) => l.date.startsWith(selectedMonth))
      : data?.recentLogs || [];

  const pct = Math.max(0, Math.min(100, activeStats.percentage || 0));
  const circumference = 2 * Math.PI * 34; // ~213.6
  const dashOffset = circumference - (pct / 100) * circumference;
  const ringColor =
    activeStats.workingDays === 0
      ? "#244B3C"
      : pct >= 75
        ? "#16A34A"
        : pct >= 60
          ? "#D97706"
          : "#E11D48";

  const wd = activeStats.workingDays;
  const presentWidth = wd > 0 ? Math.round((activeStats.present / wd) * 100) : 0;
  const absentWidth = wd > 0 ? Math.round((activeStats.absent / wd) * 100) : 0;

  return (
    <ErpLayout user={user} title="View Attendance" showBack backTo="/">
      {/* Prominent Holiday Banner when todayStatus === "Holiday" */}
      {!isLoading && data?.todayStatus === "Holiday" && (
        <div className="bg-[#FFFBEB] border-2 border-[#F59E0B]/70 rounded-2xl p-4 shadow-sm flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
            <Sun className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif font-bold text-base text-slate-900">
              Today is a Holiday
            </h2>
            <p className="text-xs text-slate-700 mt-0.5">
              {formatFullDate(data.todayDate)} •{" "}
              <span className="font-bold text-amber-800">
                {data.todayHolidayReason || "School Holiday"}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Period Toggle + Attendance % Summary Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="bg-slate-100 p-1 rounded-xl grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setPeriodMode("year")}
            className={`py-2 rounded-lg text-xs font-bold transition-colors ${
              periodMode === "year" ? "bg-[#244B3C] text-white" : "text-slate-600"
            }`}
          >
            Academic Year
          </button>
          <button
            type="button"
            onClick={() => setPeriodMode("month")}
            className={`py-2 rounded-lg text-xs font-bold transition-colors ${
              periodMode === "month" ? "bg-[#244B3C] text-white" : "text-slate-600"
            }`}
          >
            Month
          </button>
        </div>

        {periodMode === "month" && (
          <div className="flex items-center justify-between gap-2 bg-[#FDF6EC] border border-amber-200/80 rounded-xl px-3 py-2">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#244B3C]" />
              Select Month
            </span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || getCurrentMonthIso())}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900 outline-none"
            />
          </div>
        )}

        {isLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
            <span className="text-xs font-medium">Loading attendance summary...</span>
          </div>
        ) : errorMsg ? (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : (
          <>
            {/* Attendance % Circular Ring + Summary Counters */}
            <div className="flex items-center justify-around py-2">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 80 80">
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="8"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <span
                  className="absolute text-sm font-extrabold"
                  style={{ color: ringColor }}
                >
                  {pct}%
                </span>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-6">
                  <span className="text-slate-600">Working Days</span>
                  <span className="font-bold text-slate-900">
                    {activeStats.workingDays}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <span className="text-emerald-700">Days Present</span>
                  <span className="font-bold text-emerald-700">
                    {activeStats.present}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <span className="text-rose-600">Days Absent</span>
                  <span className="font-bold text-rose-600">
                    {activeStats.absent}
                  </span>
                </div>
              </div>
            </div>

            {/* Visual Horizontal Bar Comparison (Present / Absent) */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Attendance Breakdown (Holidays Excluded)
              </p>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-emerald-700">Present</span>
                  <span className="text-slate-700">
                    {activeStats.present} ({presentWidth}%)
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${presentWidth}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-rose-600">Absent</span>
                  <span className="text-slate-700">
                    {activeStats.absent} ({absentWidth}%)
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all"
                    style={{ width: `${absentWidth}%` }}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Recent Attendance Log */}
      {!isLoading && !errorMsg && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="font-serif font-bold text-sm text-slate-900">
              Recent Attendance Log
            </h3>
            <span className="text-[11px] font-semibold text-slate-500">
              {recentLogs.length} entr{recentLogs.length === 1 ? "y" : "ies"}
            </span>
          </div>

          {recentLogs.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              No attendance records saved yet for this period.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {recentLogs.map((entry) => {
                const isPresent = entry.status === "Present";
                const isHoliday = entry.status === "Holiday";
                return (
                  <div
                    key={entry.date}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      isHoliday
                        ? "bg-[#FFFBEB] border-amber-200"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isHoliday ? (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : isPresent ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {formatFullDate(entry.date)}
                        </p>
                        {isHoliday && entry.holidayReason && (
                          <p className="text-[11px] text-amber-800 truncate">
                            {entry.holidayReason}
                          </p>
                        )}
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                        isHoliday
                          ? "bg-sky-50 border-sky-200 text-sky-700"
                          : isPresent
                            ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                            : "bg-rose-50 border-rose-200 text-rose-700"
                      }`}
                    >
                      {isHoliday ? "Holiday" : entry.status}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ErpLayout>
  );
}
