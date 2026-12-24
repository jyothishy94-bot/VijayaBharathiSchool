import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  BarChart3,
  Briefcase,
  CalendarCheck,
  CheckCheck,
  CheckCircle2,
  Loader2,
  Lock,
  MessageCircle,
  Save,
  Sun,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpConfirmModal, ErpConfirmTone } from "@/components/ErpConfirmModal";
import { ErpSelect } from "@/components/ErpSelect";
import { useToast } from "@/hooks/use-toast";
import {
  AttendanceDayType,
  AttendanceStatus,
  ClassAttendanceResponse,
  ClassAttendanceStudent,
  ClassAttendanceSummaryResponse,
  ErpUser,
  clearLocalErpDraft,
  fetchClassAttendance,
  fetchClassAttendanceSummary,
  fetchErpDraft,
  getLocalErpDraft,
  getStoredErpToken,
  getStoredErpUser,
  isAccountDeactivatedError,
  saveClassAttendance,
  saveErpDraft,
  saveLocalErpDraft,
  subscribeErpDataUpdated,
} from "@/lib/erpApi";
import { VALID_CLASSES } from "@/lib/firebase";

const SECTIONS = ["A", "B", "C", "D"] as const;
const HOLIDAY_PRESETS = [
  "Sunday",
  "Festival Holiday",
  "Public Holiday",
  "Rain Holiday",
] as const;

const getTodayIso = () => new Date().toLocaleDateString("en-CA");
const getCurrentMonthIso = () => getTodayIso().slice(0, 7);

function formatAttendanceDateLabel(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const getPctBadgeClass = (pct: number, workingDays: number) => {
  if (workingDays === 0) return "bg-slate-100 text-slate-500 border-slate-200";
  if (pct >= 75) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (pct >= 60) return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-rose-50 text-rose-700 border-rose-200";
};

export default function ErpAttendance() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const isTeacher = user?.role === "teacher";
  const teacherGrade = isTeacher ? String(user?.assignedGrade || "").trim() : "";
  const teacherSection = isTeacher
    ? String(user?.assignedSection || "").trim().toUpperCase()
    : "";
  const isUnassignedTeacher = Boolean(
    isTeacher && (!teacherGrade || !teacherSection)
  );
  const isGradeLocked = Boolean(
    isTeacher && teacherGrade && teacherGrade.toUpperCase() !== "ALL"
  );
  const isSectionLocked = Boolean(
    isTeacher && teacherSection && teacherSection !== "ALL"
  );

  const [activeTab, setActiveTab] = useState<"mark" | "report">("mark");
  const [grade, setGrade] = useState<string>(
    isGradeLocked ? teacherGrade : "Class 9"
  );
  const [section, setSection] = useState<string>(
    isSectionLocked ? teacherSection : "A"
  );
  const effectiveGrade = isGradeLocked ? teacherGrade : grade;
  const effectiveSection = isSectionLocked ? teacherSection : section;
  const [date, setDate] = useState<string>(getTodayIso);
  const [month, setMonth] = useState<string>(getCurrentMonthIso);
  const [allTimeReport, setAllTimeReport] = useState<boolean>(false);

  // Mark Daily Attendance state
  const [attendanceData, setAttendanceData] = useState<ClassAttendanceResponse | null>(
    null
  );
  const [dayType, setDayType] = useState<AttendanceDayType>("working");
  const [holidayReason, setHolidayReason] = useState<string>("");
  const [applyAllClasses, setApplyAllClasses] = useState<boolean>(
    user?.role === "principal"
  );
  const [draftRecords, setDraftRecords] = useState<Record<string, AttendanceStatus>>({});
  const [draftRestored, setDraftRestored] = useState<boolean>(false);
  const [isDeactivated, setIsDeactivated] = useState<boolean>(false);
  const [isLoadingDaily, setIsLoadingDaily] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Confirmation modal state
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    summary?: string;
    confirmLabel: string;
    tone: ErpConfirmTone;
    action: () => Promise<void>;
  } | null>(null);

  // Monthly Report state
  const [reportData, setReportData] = useState<ClassAttendanceSummaryResponse | null>(
    null
  );
  const [isLoadingReport, setIsLoadingReport] = useState(false);

  const [errorMsg, setErrorMsg] = useState("");
  const draftSyncTimerRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role === "parent") {
      setLocation("/attendance-view");
    }
  }, [user, setLocation]);

  const draftScopeKey = `${effectiveGrade}__${effectiveSection}__${date}`;

  const persistAttendanceDraft = (
    nextRecords: Record<string, AttendanceStatus>,
    nextDayType: AttendanceDayType,
    nextHolidayReason: string
  ) => {
    if (!user || isUnassignedTeacher || isDeactivated) return;
    const payload = {
      dayType: nextDayType,
      holidayReason: nextHolidayReason,
      records: nextRecords,
    };
    saveLocalErpDraft(user.username, "attendance", draftScopeKey, payload);
    if (draftSyncTimerRef.current !== null) {
      window.clearTimeout(draftSyncTimerRef.current);
    }
    draftSyncTimerRef.current = window.setTimeout(() => {
      saveErpDraft("attendance", draftScopeKey, payload).catch((err) => {
        if (isAccountDeactivatedError(err)) {
          setIsDeactivated(true);
        }
      });
    }, 650);
  };

  const loadDailyAttendance = async () => {
    if (!user || user.role === "parent" || isUnassignedTeacher) return;
    setIsLoadingDaily(true);
    setErrorMsg("");
    setDraftRestored(false);
    try {
      const res = await fetchClassAttendance(effectiveGrade, effectiveSection, date);
      setAttendanceData(res);
      const initial: Record<string, AttendanceStatus> = {};
      res.students.forEach((stu) => {
        initial[stu.admissionNo] = stu.status === "Absent" ? "Absent" : "Present";
      });
      let resolvedDayType: AttendanceDayType = res.dayType || "working";
      let resolvedHolidayReason = res.holidayReason || "";
      let resolvedRecords = initial;

      const lockedByServer =
        user.role === "teacher" &&
        Boolean(res.alreadyMarked || res.lockedForTeacher);

      if (!lockedByServer) {
        const localDraft = getLocalErpDraft<{
          dayType?: AttendanceDayType;
          holidayReason?: string;
          records?: Record<string, AttendanceStatus>;
        }>(user.username, "attendance", draftScopeKey);

        let remoteDraft: {
          data: {
            dayType?: AttendanceDayType;
            holidayReason?: string;
            records?: Record<string, AttendanceStatus>;
          };
          updatedAt?: string;
        } | null = null;
        if (!localDraft) {
          remoteDraft = await fetchErpDraft<{
            dayType?: AttendanceDayType;
            holidayReason?: string;
            records?: Record<string, AttendanceStatus>;
          }>("attendance", draftScopeKey).catch((err) => {
            if (isAccountDeactivatedError(err)) setIsDeactivated(true);
            return null;
          });
        }

        const draftPayload = localDraft?.data || remoteDraft?.data;
        if (draftPayload && typeof draftPayload === "object") {
          if (draftPayload.dayType === "working" || draftPayload.dayType === "holiday") {
            resolvedDayType = draftPayload.dayType;
          }
          if (typeof draftPayload.holidayReason === "string" && draftPayload.holidayReason) {
            resolvedHolidayReason = draftPayload.holidayReason;
          }
          if (draftPayload.records && typeof draftPayload.records === "object") {
            resolvedRecords = { ...initial };
            Object.entries(draftPayload.records).forEach(([adm, st]) => {
              if (adm in resolvedRecords && (st === "Present" || st === "Absent")) {
                resolvedRecords[adm] = st;
              }
            });
          }
          setDraftRestored(true);
        }
      }

      setDayType(resolvedDayType);
      setHolidayReason(resolvedHolidayReason);
      setDraftRecords(resolvedRecords);
    } catch (err: any) {
      if (isAccountDeactivatedError(err)) {
        setIsDeactivated(true);
        const localDraft = getLocalErpDraft<{
          dayType?: AttendanceDayType;
          holidayReason?: string;
          records?: Record<string, AttendanceStatus>;
        }>(user.username, "attendance", draftScopeKey);
        if (localDraft?.data) {
          if (localDraft.data.dayType) setDayType(localDraft.data.dayType);
          if (typeof localDraft.data.holidayReason === "string") {
            setHolidayReason(localDraft.data.holidayReason);
          }
          if (localDraft.data.records) setDraftRecords(localDraft.data.records);
          setDraftRestored(true);
        }
      } else {
        setErrorMsg(err.message || "Failed to load daily roll call.");
      }
    } finally {
      setIsLoadingDaily(false);
    }
  };

  const loadMonthlyReport = async () => {
    if (!user || user.role === "parent" || isUnassignedTeacher) return;
    setIsLoadingReport(true);
    setErrorMsg("");
    try {
      const res = await fetchClassAttendanceSummary(
        effectiveGrade,
        effectiveSection,
        allTimeReport ? "all" : month
      );
      setReportData(res);
    } catch (err: any) {
      if (isAccountDeactivatedError(err)) {
        setIsDeactivated(true);
      } else {
        setErrorMsg(err.message || "Failed to load monthly attendance report.");
      }
    } finally {
      setIsLoadingReport(false);
    }
  };

  useEffect(() => {
    if (isUnassignedTeacher) {
      setIsLoadingDaily(false);
      setIsLoadingReport(false);
      return;
    }
    if (activeTab === "mark") {
      loadDailyAttendance();
    } else {
      loadMonthlyReport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, effectiveGrade, effectiveSection, date, month, allTimeReport, isUnassignedTeacher]);

  useEffect(() => {
    if (isUnassignedTeacher) return;
    return subscribeErpDataUpdated(["attendance", "students"], () => {
      if (activeTab === "mark") {
        void loadDailyAttendance();
      } else {
        void loadMonthlyReport();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, effectiveGrade, effectiveSection, date, month, allTimeReport, isUnassignedTeacher]);

  const students = attendanceData?.students || [];

  const liveCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    students.forEach((stu) => {
      const st = draftRecords[stu.admissionNo] || "Present";
      if (st === "Absent") absent += 1;
      else present += 1;
    });
    return { total: students.length, present, absent };
  }, [students, draftRecords]);

  if (!user || user.role === "parent") return null;

  const isLockedForTeacher =
    user.role === "teacher" &&
    Boolean(attendanceData?.alreadyMarked || attendanceData?.lockedForTeacher);
  const canEditRollCall = !isLockedForTeacher && !isDeactivated;

  const setStudentStatus = (admissionNo: string, status: AttendanceStatus) => {
    if (!canEditRollCall) return;
    setDraftRecords((prev) => {
      const next = { ...prev, [admissionNo]: status };
      persistAttendanceDraft(next, dayType, holidayReason);
      return next;
    });
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    if (!canEditRollCall) return;
    const next: Record<string, AttendanceStatus> = {};
    students.forEach((stu) => {
      next[stu.admissionNo] = status;
    });
    setDraftRecords(next);
    persistAttendanceDraft(next, dayType, holidayReason);
  };

  const handleSendWhatsApp = (stu: ClassAttendanceStudent) => {
    const rawDigits = String(stu.phone || "").replace(/\D/g, "");
    if (!rawDigits || rawDigits.length < 10) {
      toast({
        title: "Parent Phone Missing",
        description: "No parent phone number registered for this student.",
        variant: "destructive",
      });
      return;
    }
    const cleanPhone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
    const relation =
      stu.gender?.toLowerCase() === "male"
        ? "son"
        : stu.gender?.toLowerCase() === "female"
          ? "daughter"
          : "ward";
    const parentName = stu.guardianName?.trim() || "Parent";
    const formattedDate = formatAttendanceDateLabel(date);
    const schoolLine =
      "If your child is not absent or in case of any query, kindly inform the school management or contact +91 94405 83566.";
    const message = [
      `Dear ${parentName},`,
      ``,
      `Your ${relation} ${stu.studentName} (${effectiveGrade}, Section ${effectiveSection}) was marked absent on ${formattedDate}.`,
      ``,
      schoolLine,
      ``,
      `- VIJAYA BHARATHI E.M. HIGH SCHOOL`,
    ].join("\n");
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = url;
    }
  };

  const handleSaveHoliday = () => {
    if (!canEditRollCall || isUnassignedTeacher) return;
    const reason = holidayReason.trim() || "School Holiday";
    setConfirmState({
      title: "Confirm Save Holiday",
      description: `Mark ${formatAttendanceDateLabel(date)} as a school holiday?`,
      summary: `${effectiveGrade} • Section ${effectiveSection} (${date})\nHoliday: ${reason}${user.role === "principal" && applyAllClasses ? "\nApplies to: All Classes & Sections" : ""}`,
      confirmLabel: "Save Holiday",
      tone: "warning",
      action: async () => {
        setIsSaving(true);
        setErrorMsg("");
        try {
          const res = await saveClassAttendance({
            grade: effectiveGrade,
            section: effectiveSection,
            date,
            dayType: "holiday",
            holidayReason: reason,
            applyAllClasses: user.role === "principal" ? applyAllClasses : false,
          });
          clearLocalErpDraft(user.username, "attendance", draftScopeKey);
          setDraftRestored(false);
          toast({
            title: "Holiday Saved",
            description:
              res.classesUpdated && res.classesUpdated > 1
                ? `${date} marked as Holiday (${reason}) across ${res.classesUpdated} class/section rosters.`
                : `${effectiveGrade} – Section ${effectiveSection} (${date}) marked as Holiday: ${reason}.`,
          });
          await loadDailyAttendance();
        } catch (err: any) {
          if (isAccountDeactivatedError(err)) {
            setIsDeactivated(true);
          } else {
            setErrorMsg(err.message || "Failed to save holiday.");
          }
        } finally {
          setIsSaving(false);
        }
      },
    });
  };

  const handleSaveAttendance = () => {
    if (students.length === 0 || !canEditRollCall || isUnassignedTeacher) return;
    setConfirmState({
      title: "Confirm Save Attendance",
      description: `Submit daily attendance for ${effectiveGrade} – Section ${effectiveSection}?`,
      summary: `Date: ${formatAttendanceDateLabel(date)} (${date})\n${liveCounts.present} Present, ${liveCounts.absent} Absent (${liveCounts.total} Total)`,
      confirmLabel: "Save Attendance",
      tone: "save",
      action: async () => {
        setIsSaving(true);
        setErrorMsg("");
        try {
          const res = await saveClassAttendance({
            grade: effectiveGrade,
            section: effectiveSection,
            date,
            dayType: "working",
            records: draftRecords,
          });
          clearLocalErpDraft(user.username, "attendance", draftScopeKey);
          setDraftRestored(false);
          toast({
            title: "Attendance Saved",
            description: `${effectiveGrade} – Section ${effectiveSection} (${date}): ${res.summary?.present ?? 0} Present, ${res.summary?.absent ?? 0} Absent.`,
          });
          await loadDailyAttendance();
        } catch (err: any) {
          if (isAccountDeactivatedError(err)) {
            setIsDeactivated(true);
          } else {
            setErrorMsg(err.message || "Failed to save attendance.");
          }
        } finally {
          setIsSaving(false);
        }
      },
    });
  };

  return (
    <ErpLayout user={user} title="Daily Attendance" showBack>
      {isUnassignedTeacher ? (
        <div className="bg-[#FDF6EC] border border-amber-300 rounded-2xl p-6 text-center space-y-2.5 shadow-sm">
          <Lock className="w-9 h-9 text-amber-700 mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Class Assignment Required
          </p>
          <p className="text-xs text-slate-700 max-w-sm mx-auto leading-relaxed">
            No class and section assigned to your account yet. Please contact the Principal.
          </p>
        </div>
      ) : (
        <>
      {/* Top 2-Tab Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("mark")}
          className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === "mark"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <CalendarCheck className="w-4 h-4" />
          <span>Mark Daily Attendance</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("report")}
          className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === "report"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Monthly Report (%)</span>
        </button>
      </div>

      {/* Class, Section & Date/Month Selectors */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        {isTeacher && (
          <div className="flex items-center justify-between gap-2 pb-1 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] text-[11px] font-bold">
              <Lock className="w-3 h-3 text-amber-700" />
              Scope:{" "}
              {teacherGrade.toUpperCase() === "ALL" ? "All Classes" : teacherGrade} •{" "}
              {teacherSection === "ALL" ? "All Sections" : `Sec ${teacherSection}`}
            </span>
            {draftRestored && activeTab === "mark" && !isLockedForTeacher && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                Draft restored
              </span>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
              Class
            </label>
            <ErpSelect
              label="Select Class"
              disabled={isGradeLocked}
              value={effectiveGrade}
              onChange={(val) => {
                if (!isGradeLocked) setGrade(val);
              }}
              options={
                isGradeLocked
                  ? [{ value: effectiveGrade, label: effectiveGrade }]
                  : VALID_CLASSES.map((g) => ({ value: g, label: g }))
              }
              className="px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
              Section
            </label>
            <ErpSelect
              label="Select Section"
              disabled={isSectionLocked}
              value={effectiveSection}
              onChange={(val) => {
                if (!isSectionLocked) setSection(val);
              }}
              options={
                isSectionLocked
                  ? [
                      {
                        value: effectiveSection,
                        label: `Section ${effectiveSection}`,
                      },
                    ]
                  : SECTIONS.map((s) => ({
                      value: s,
                      label: `Section ${s}`,
                    }))
              }
              className="px-3 py-2 text-xs"
            />
          </div>
        </div>

        {activeTab === "mark" ? (
          <div className="flex flex-wrap items-end justify-between gap-2.5 pt-1 border-t border-slate-100">
            <div className="flex-1 min-w-[150px]">
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                Attendance Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value || getTodayIso())}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs font-semibold text-slate-900 outline-none"
              />
            </div>

            <span
              className={`px-3 py-2 rounded-xl text-[11px] font-bold border ${
                attendanceData?.alreadyMarked
                  ? attendanceData.dayType === "holiday"
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : attendanceData?.isDefaultSunday
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              {attendanceData?.alreadyMarked
                ? `${attendanceData.dayType === "holiday" ? "Saved Holiday" : "Saved"}${
                    attendanceData.markedByName ? ` (by ${attendanceData.markedByName})` : ""
                  }`
                : attendanceData?.isDefaultSunday
                  ? "Sunday (Default Holiday)"
                  : "New Roll Call"}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-2.5 pt-1 border-t border-slate-100">
            <div className="flex-1 min-w-[150px]">
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                Month
              </label>
              <input
                type="month"
                value={month}
                disabled={allTimeReport}
                onChange={(e) => setMonth(e.target.value || getCurrentMonthIso())}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs font-semibold text-slate-900 outline-none disabled:opacity-50"
              />
            </div>

            <button
              type="button"
              onClick={() => setAllTimeReport((v) => !v)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                allTimeReport
                  ? "bg-[#244B3C] border-[#244B3C] text-white"
                  : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              {allTimeReport ? "Showing: All Time" : "All Time"}
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeTab === "mark" ? (
        isLoadingDaily ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
            <span className="text-xs font-medium">Loading date status &amp; roster...</span>
          </div>
        ) : (
          <>
            {/* Teacher Date Lock Banner */}
            {isLockedForTeacher && (
              <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-start gap-2.5 text-amber-900 shadow-sm">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <p className="font-bold">Attendance Locked for {date}</p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Attendance for this date has already been submitted and cannot be edited by teachers. Contact the Principal if any correction is needed. You can still send WhatsApp absence alerts below.
                  </p>
                </div>
              </div>
            )}

            {/* Step 1: Day Status Gate (Working Day vs Holiday) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-serif font-bold text-sm text-slate-900">
                  Step 1: Day Status for {date}
                </h3>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Working or Holiday
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!canEditRollCall}
                  onClick={() => {
                    setDayType("working");
                    persistAttendanceDraft(draftRecords, "working", holidayReason);
                  }}
                  className={`p-3 rounded-xl border-2 text-left transition-all flex items-start gap-2.5 disabled:opacity-60 ${
                    dayType === "working"
                      ? "bg-[#F0FDF4] border-[#244B3C] shadow-sm"
                      : "bg-slate-50 border-slate-200 opacity-80"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      dayType === "working"
                        ? "bg-[#244B3C] text-white"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-slate-900">Working Day</p>
                    <p className="text-[10px] text-slate-600 leading-tight mt-0.5">
                      Regular School Day — Mark Attendance
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!canEditRollCall}
                  onClick={() => {
                    const nextReason = holidayReason.trim()
                      ? holidayReason
                      : attendanceData?.isDefaultSunday
                        ? "Sunday"
                        : "School Holiday";
                    setDayType("holiday");
                    setHolidayReason(nextReason);
                    persistAttendanceDraft(draftRecords, "holiday", nextReason);
                  }}
                  className={`p-3 rounded-xl border-2 text-left transition-all flex items-start gap-2.5 disabled:opacity-60 ${
                    dayType === "holiday"
                      ? "bg-[#FFFBEB] border-[#F59E0B] shadow-sm"
                      : "bg-slate-50 border-slate-200 opacity-80"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      dayType === "holiday"
                        ? "bg-[#F59E0B] text-white"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    <Sun className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-slate-900">Holiday</p>
                    <p className="text-[10px] text-slate-600 leading-tight mt-0.5">
                      Holiday — No Classes
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {dayType === "holiday" ? (
              /* Branch A: Dedicated Holiday Dashboard Card (No Roll-Call List) */
              <div className="bg-[#FFFBEB] border-2 border-[#F59E0B]/70 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-full bg-[#F59E0B] text-white flex items-center justify-center shrink-0 shadow-sm">
                      <Sun className="w-6 h-6" />
                    </div>
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white border border-amber-300 text-amber-800">
                        {attendanceData?.alreadyMarked && attendanceData.dayType === "holiday"
                          ? "Saved Holiday"
                          : attendanceData?.isDefaultSunday
                            ? "Sunday Holiday"
                            : "Holiday Mode"}
                      </span>
                      <h3 className="font-serif font-bold text-base text-slate-900 mt-1">
                        Holiday Selected for {date}
                      </h3>
                      <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                        Holidays are excluded from working days so attendance percentages remain accurate for students and staff.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Preset Chips */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-700">Quick Reason Presets</p>
                  <div className="flex flex-wrap gap-1.5">
                    {HOLIDAY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={!canEditRollCall}
                        onClick={() => {
                          setHolidayReason(preset);
                          persistAttendanceDraft(draftRecords, dayType, preset);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-60 ${
                          holidayReason.trim() === preset
                            ? "bg-[#F59E0B] border-[#F59E0B] text-white"
                            : "bg-white border-amber-200 text-slate-700"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Editable Holiday Reason */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Holiday Reason
                  </label>
                  <input
                    type="text"
                    disabled={!canEditRollCall}
                    value={holidayReason}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHolidayReason(val);
                      persistAttendanceDraft(draftRecords, dayType, val);
                    }}
                    placeholder="e.g. Sunday, Festival Holiday, Public Holiday"
                    className="w-full px-3.5 py-2.5 bg-white border border-amber-300 focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none disabled:opacity-60"
                  />
                </div>

                {/* Principal: Apply to all classes & sections */}
                {user.role === "principal" && (
                  <label className="flex items-center gap-2.5 bg-white/80 border border-amber-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyAllClasses}
                      onChange={(e) => setApplyAllClasses(e.target.checked)}
                      className="rounded border-amber-400 text-[#244B3C] focus:ring-[#244B3C]"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      Apply this holiday to all classes &amp; sections
                    </span>
                  </label>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={isSaving || !canEditRollCall}
                    onClick={handleSaveHoliday}
                    className="w-full py-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving Holiday...</span>
                      </>
                    ) : isLockedForTeacher ? (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>Holiday Locked (Principal Only)</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Save Holiday</span>
                      </>
                    )}
                  </button>

                  {!isLockedForTeacher && (
                    <button
                      type="button"
                      onClick={() => setDayType("working")}
                      className="w-full py-2 text-xs font-bold text-[#244B3C] hover:underline"
                    >
                      Switch to Working Day instead
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Branch B: Working Day Roll Call */
              <>
                {/* Live Counter Strip (Total / Present / Absent) */}
                <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-base font-bold text-slate-900">{liveCounts.total}</p>
                    <p className="text-[10px] font-semibold text-slate-500 uppercase">
                      Total
                    </p>
                  </div>
                  <div className="border-l border-slate-200">
                    <p className="text-base font-bold text-emerald-700">
                      {liveCounts.present}
                    </p>
                    <p className="text-[10px] font-semibold text-emerald-700 uppercase">
                      Present
                    </p>
                  </div>
                  <div className="border-l border-slate-200">
                    <p className="text-base font-bold text-rose-600">{liveCounts.absent}</p>
                    <p className="text-[10px] font-semibold text-rose-600 uppercase">
                      Absent
                    </p>
                  </div>
                </div>

                {students.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
                    <Users className="w-10 h-10 text-slate-300 mx-auto" />
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        No Students in {effectiveGrade} – Section {effectiveSection}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                        Add real students in the Student Directory first to start taking daily attendance.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLocation("/students")}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#244B3C] text-white text-xs font-bold shadow-sm"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Open Student Directory</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 pb-20">
                    {/* Quick Bulk Buttons */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={!canEditRollCall}
                        onClick={() => handleMarkAll("Present")}
                        className="py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCheck className="w-4 h-4" />
                        <span>All Present</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canEditRollCall}
                        onClick={() => handleMarkAll("Absent")}
                        className="py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>All Absent</span>
                      </button>
                    </div>

                    {/* Roll Call Student Cards */}
                    {students.map((stu) => {
                      const current = draftRecords[stu.admissionNo] || "Present";
                      return (
                        <div
                          key={stu.admissionNo}
                          className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded-md bg-[#FDF6EC] border border-amber-200 text-[#244B3C] font-mono text-[11px] font-bold shrink-0">
                                  {stu.rollNo || "—"}
                                </span>
                                <p className="font-bold text-sm text-slate-900 truncate">
                                  {stu.studentName}
                                </p>
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 mt-1">
                                {stu.admissionNo}
                              </p>
                            </div>

                            {/* 2 Status Pills: P / A */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={!canEditRollCall}
                                onClick={() => setStudentStatus(stu.admissionNo, "Present")}
                                className={`w-11 h-10 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-75 ${
                                  current === "Present"
                                    ? "bg-emerald-600 border-emerald-600 text-white shadow-sm"
                                    : "bg-slate-50 border-slate-200 text-slate-500"
                                }`}
                                aria-label={`Mark ${stu.studentName} Present`}
                              >
                                P
                              </button>
                              <button
                                type="button"
                                disabled={!canEditRollCall}
                                onClick={() => setStudentStatus(stu.admissionNo, "Absent")}
                                className={`w-11 h-10 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-75 ${
                                  current === "Absent"
                                    ? "bg-rose-600 border-rose-600 text-white shadow-sm"
                                    : "bg-slate-50 border-slate-200 text-slate-500"
                                }`}
                                aria-label={`Mark ${stu.studentName} Absent`}
                              >
                                A
                              </button>
                            </div>
                          </div>

                          {/* One-Tap WhatsApp Alert when Absent */}
                          {current === "Absent" && (
                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-600 truncate">
                                Parent:{" "}
                                <span className="font-mono font-semibold text-slate-800">
                                  {stu.phone || "Not registered"}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleSendWhatsApp(stu)}
                                className="px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shrink-0"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>WhatsApp</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Sticky Bottom Save Attendance Button */}
                    <div className="sticky bottom-12 z-20 pt-2">
                      <button
                        type="button"
                        disabled={isSaving || !canEditRollCall}
                        onClick={handleSaveAttendance}
                        className="w-full py-3.5 rounded-2xl bg-[#244B3C] hover:opacity-95 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Saving Attendance...</span>
                          </>
                        ) : isLockedForTeacher ? (
                          <>
                            <Lock className="w-4 h-4" />
                            <span>Attendance Locked (Principal Only)</span>
                          </>
                        ) : (
                          <>
                            <Save className="w-4 h-4" />
                            <span>Save Attendance</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )
      ) : /* Tab 2: Monthly Report (%) */ isLoadingReport ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Calculating monthly report...</span>
        </div>
      ) : !reportData || reportData.students.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              No Students in {effectiveGrade} – Section {effectiveSection}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Add students in Student Directory to view monthly attendance percentages.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 pb-4">
          <div className="bg-[#FDF6EC] border border-amber-200/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#244B3C]">
              {reportData.grade} – Section {reportData.section} (
              {reportData.month === "all" ? "All Time" : reportData.month})
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              {reportData.workingDays} Working Day
              {reportData.workingDays === 1 ? "" : "s"}
            </span>
          </div>

          {reportData.students.map((stu) => (
            <div
              key={stu.admissionNo}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">
                      {stu.rollNo || "—"}
                    </span>
                    <p className="font-bold text-sm text-slate-900 truncate">
                      {stu.studentName}
                    </p>
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {stu.admissionNo}
                  </p>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-extrabold border shrink-0 ${getPctBadgeClass(
                    stu.percentage,
                    stu.workingDays
                  )}`}
                >
                  {stu.percentage}%
                </span>
              </div>

              {/* Mini Progress Bar */}
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    stu.workingDays === 0
                      ? "bg-slate-300"
                      : stu.percentage >= 75
                        ? "bg-emerald-600"
                        : stu.percentage >= 60
                          ? "bg-amber-500"
                          : "bg-rose-600"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, stu.percentage))}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-600 pt-0.5">
                <span>Working: {stu.workingDays}</span>
                <span className="text-emerald-700 font-semibold">
                  Present: {stu.present}
                </span>
                <span className="text-rose-600 font-semibold">
                  Absent: {stu.absent}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
        </>
      )}

      <ErpConfirmModal
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || "Confirm Action"}
        description={confirmState?.description || ""}
        summary={confirmState?.summary}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        cancelLabel="Recheck"
        tone={confirmState?.tone || "save"}
        isBusy={isSaving}
        onCancel={() => {
          if (!isSaving) setConfirmState(null);
        }}
        onConfirm={async () => {
          if (!confirmState) return;
          await confirmState.action();
          setConfirmState(null);
        }}
      />
    </ErpLayout>
  );
}
