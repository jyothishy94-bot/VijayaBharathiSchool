import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Loader2,
  Lock,
  Save,
  Users,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { ErpSelect } from "@/components/ErpSelect";
import {
  ProgressCardView,
  getGradeBadgeStyle,
} from "@/components/ProgressCardView";
import { useToast } from "@/hooks/use-toast";
import {
  ErpProgressExamCard,
  ErpStudent,
  ErpStudentProgressResponse,
  ErpStudentSubjectEntry,
  ErpUser,
  clearLocalErpDraft,
  fetchErpDraft,
  fetchErpStudents,
  fetchStudentAllSubjectMarks,
  fetchStudentProgressCard,
  getLocalErpDraft,
  getStoredErpToken,
  getStoredErpUser,
  isAccountDeactivatedError,
  isIitEligible,
  saveErpDraft,
  saveLocalErpDraft,
  saveStudentAllSubjectMarks,
  subscribeErpDataUpdated,
} from "@/lib/erpApi";
import { sharePdfOnWhatsApp } from "@/lib/nativeDownload";
import { buildProgressCardPdfBase64 } from "@/lib/pdfGenerator";

const EXAM_OPTIONS = ["FA-1", "FA-2", "SA-1", "FA-3", "FA-4", "SA-2"];
const CLASS_OPTIONS = [
  "LKG",
  "UKG",
  "Class 1",
  "Class 2",
  "Class 3",
  "Class 4",
  "Class 5",
  "Class 6",
  "Class 7",
  "Class 8",
  "Class 9",
  "Class 10",
];
const SECTION_OPTIONS = ["A", "B", "C", "D"];

function calculateLeapGrade(percentage: number): string {
  if (percentage >= 91) return "A1";
  if (percentage >= 81) return "A2";
  if (percentage >= 71) return "B1";
  if (percentage >= 61) return "B2";
  if (percentage >= 51) return "C1";
  if (percentage >= 41) return "C2";
  if (percentage >= 35) return "D";
  return "E";
}

function getSubjectSchemeLabel(subj: ErpStudentSubjectEntry): string {
  if (subj.hasInternals) {
    return `Exam ${subj.examMax} + Int ${subj.internalMax} = ${subj.maxMarks}`;
  }
  return `Max ${subj.maxMarks}`;
}

export default function ErpMarks() {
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

  const [activeTab, setActiveTab] = useState<"entry" | "preview">("entry");

  const [examName, setExamName] = useState<string>("FA-1");
  const [grade, setGrade] = useState<string>(() =>
    isGradeLocked ? teacherGrade : "Class 9"
  );
  const [section, setSection] = useState<string>(() =>
    isSectionLocked ? teacherSection : "A"
  );
  const effectiveGrade = isGradeLocked ? teacherGrade : grade;
  const effectiveSection = isSectionLocked ? teacherSection : section;

  // Class students list & selected student
  const [classStudents, setClassStudents] = useState<ErpStudent[]>([]);
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(true);
  const [selectedStudentAdm, setSelectedStudentAdm] = useState<string>("");

  // Student-wise all-subjects entry state
  const [subjectEntries, setSubjectEntries] = useState<ErpStudentSubjectEntry[]>([]);
  const [draftScores, setDraftScores] = useState<
    Record<string, { examStr: string; internalStr: string; absent: boolean }>
  >({});
  const [rangeWarnings, setRangeWarnings] = useState<Record<string, string>>({});
  const [draftRestored, setDraftRestored] = useState<boolean>(false);
  const [isDeactivated, setIsDeactivated] = useState<boolean>(false);
  const [isLoadingMarks, setIsLoadingMarks] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [pendingSavePayload, setPendingSavePayload] = useState<{
    entries: Array<{
      subject: string;
      examScore: number | null;
      internalScore: number | null;
      score: number | null;
      absent: boolean;
    }>;
    enteredCount: number;
  } | null>(null);
  const draftSyncTimerRef = React.useRef<number | null>(null);

  // Preview tab state
  const [progressData, setProgressData] =
    useState<ErpStudentProgressResponse | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [isSharingPdf, setIsSharingPdf] = useState<boolean>(false);

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role === "parent") {
      setLocation("/marks-view");
    }
  }, [user, setLocation]);

  // Load students for chosen Class & Section
  const loadClassRoster = useCallback(async () => {
    if (!user || user.role === "parent" || isUnassignedTeacher) {
      setIsLoadingStudents(false);
      return;
    }
    setIsLoadingStudents(true);
    setErrorMsg("");
    try {
      const list = await fetchErpStudents({
        grade: effectiveGrade,
        section: effectiveSection,
        status: "Active",
      });
      setClassStudents(list);
      setSelectedStudentAdm((prev) =>
        prev && list.some((s) => s.admissionNo === prev)
          ? prev
          : list[0]?.admissionNo || ""
      );
    } catch (err) {
      if (isAccountDeactivatedError(err)) {
        setIsDeactivated(true);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load class students."
        );
        setClassStudents([]);
        setSelectedStudentAdm("");
      }
    } finally {
      setIsLoadingStudents(false);
    }
  }, [user, effectiveGrade, effectiveSection, isUnassignedTeacher]);

  useEffect(() => {
    loadClassRoster();
  }, [loadClassRoster]);

  const marksDraftScopeKey = `${examName}__${effectiveGrade}__${effectiveSection}__${selectedStudentAdm}`;

  // Load all eligible subjects' marks for selected student + exam
  const loadStudentMarks = useCallback(async () => {
    if (
      !user ||
      user.role === "parent" ||
      isUnassignedTeacher ||
      !selectedStudentAdm
    ) {
      setSubjectEntries([]);
      setDraftScores({});
      setDraftRestored(false);
      return;
    }
    setIsLoadingMarks(true);
    setErrorMsg("");
    setRangeWarnings({});
    setDraftRestored(false);
    try {
      const data = await fetchStudentAllSubjectMarks(
        examName,
        effectiveGrade,
        effectiveSection,
        selectedStudentAdm
      );
      setSubjectEntries(data.subjects);
      const nextDraft: Record<
        string,
        { examStr: string; internalStr: string; absent: boolean }
      > = {};
      for (const row of data.subjects) {
        const examVal = row.hasInternals
          ? row.examScore !== null && row.examScore !== undefined
            ? String(row.examScore)
            : ""
          : row.score !== null && row.score !== undefined
            ? String(row.score)
            : "";
        const intVal = row.hasInternals
          ? row.internalScore !== null && row.internalScore !== undefined
            ? String(row.internalScore)
            : ""
          : "";
        nextDraft[row.subject] = {
          examStr: examVal,
          internalStr: intVal,
          absent: Boolean(row.absent),
        };
      }

      const localDraft = getLocalErpDraft<{
        scores?: Record<
          string,
          { examStr: string; internalStr: string; absent: boolean }
        >;
      }>(user.username, "marks", marksDraftScopeKey);

      let remoteDraft: {
        data: {
          scores?: Record<
            string,
            { examStr: string; internalStr: string; absent: boolean }
          >;
        };
      } | null = null;
      if (!localDraft) {
        remoteDraft = await fetchErpDraft<{
          scores?: Record<
            string,
            { examStr: string; internalStr: string; absent: boolean }
          >;
        }>("marks", marksDraftScopeKey).catch((err) => {
          if (isAccountDeactivatedError(err)) setIsDeactivated(true);
          return null;
        });
      }

      const restoredScores = localDraft?.data?.scores || remoteDraft?.data?.scores;
      if (restoredScores && typeof restoredScores === "object") {
        Object.keys(nextDraft).forEach((subj) => {
          if (restoredScores[subj]) {
            nextDraft[subj] = restoredScores[subj];
          }
        });
        setDraftRestored(true);
      }

      setDraftScores(nextDraft);
    } catch (err) {
      if (isAccountDeactivatedError(err)) {
        setIsDeactivated(true);
        const localDraft = getLocalErpDraft<{
          scores?: Record<
            string,
            { examStr: string; internalStr: string; absent: boolean }
          >;
        }>(user.username, "marks", marksDraftScopeKey);
        if (localDraft?.data?.scores) {
          setDraftScores(localDraft.data.scores);
          setDraftRestored(true);
        }
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load student marks."
        );
      }
    } finally {
      setIsLoadingMarks(false);
    }
  }, [user, examName, effectiveGrade, effectiveSection, selectedStudentAdm, isUnassignedTeacher, marksDraftScopeKey]);

  useEffect(() => {
    if (activeTab === "entry" && selectedStudentAdm && !isUnassignedTeacher) {
      loadStudentMarks();
    }
  }, [activeTab, selectedStudentAdm, loadStudentMarks, isUnassignedTeacher]);

  // Strictly load the selected exam's Progress Card
  const loadPreviewCard = useCallback(async () => {
    if (!selectedStudentAdm || isUnassignedTeacher) {
      setProgressData(null);
      return;
    }
    setIsLoadingPreview(true);
    try {
      const data = await fetchStudentProgressCard(selectedStudentAdm, examName);
      setProgressData(data);
    } catch (err) {
      toast({
        title: "Preview Failed",
        description:
          err instanceof Error
            ? err.message
            : "Could not load student progress card.",
        variant: "destructive",
      });
    } finally {
      setIsLoadingPreview(false);
    }
  }, [selectedStudentAdm, examName, toast, isUnassignedTeacher]);

  useEffect(() => {
    if (activeTab === "preview" && selectedStudentAdm && !isUnassignedTeacher) {
      loadPreviewCard();
    }
  }, [activeTab, selectedStudentAdm, loadPreviewCard, isUnassignedTeacher]);

  useEffect(() => {
    if (isUnassignedTeacher) return;
    return subscribeErpDataUpdated(["marks", "students"], () => {
      void loadClassRoster();
      if (activeTab === "entry" && selectedStudentAdm) {
        void loadStudentMarks();
      } else if (activeTab === "preview" && selectedStudentAdm) {
        void loadPreviewCard();
      }
    });
  }, [
    isUnassignedTeacher,
    activeTab,
    selectedStudentAdm,
    loadClassRoster,
    loadStudentMarks,
    loadPreviewCard,
  ]);

  if (!user || user.role === "parent") return null;

  const selectedStudentObj = classStudents.find(
    (s) => s.admissionNo === selectedStudentAdm
  );

  const persistMarksDraft = (
    nextScores: Record<
      string,
      { examStr: string; internalStr: string; absent: boolean }
    >
  ) => {
    if (!user || isUnassignedTeacher || isDeactivated || !selectedStudentAdm) {
      return;
    }
    const payload = { scores: nextScores };
    saveLocalErpDraft(user.username, "marks", marksDraftScopeKey, payload);
    if (draftSyncTimerRef.current !== null) {
      window.clearTimeout(draftSyncTimerRef.current);
    }
    draftSyncTimerRef.current = window.setTimeout(() => {
      saveErpDraft("marks", marksDraftScopeKey, payload).catch((err) => {
        if (isAccountDeactivatedError(err)) {
          setIsDeactivated(true);
        }
      });
    }, 650);
  };

  const updateSubjectField = (
    row: ErpStudentSubjectEntry,
    field: "examStr" | "internalStr",
    rawValue: string
  ) => {
    if (isDeactivated) return;
    const maxAllowed =
      field === "internalStr"
        ? row.internalMax
        : row.hasInternals
          ? row.examMax
          : row.maxMarks;

    let cleanValue = rawValue;
    let warning = "";

    if (cleanValue.trim() !== "") {
      if (cleanValue.trim().startsWith("-")) {
        cleanValue = "0";
        warning = "Minimum marks allowed is 0";
      } else {
        const parsed = Number(cleanValue);
        if (!Number.isNaN(parsed)) {
          if (parsed < 0) {
            cleanValue = "0";
            warning = "Minimum marks allowed is 0";
          } else if (parsed > maxAllowed) {
            cleanValue = String(maxAllowed);
            warning = `Max allowed is ${maxAllowed}`;
          }
        }
      }
    }

    setRangeWarnings((prev) => {
      if (!warning) {
        const copy = { ...prev };
        delete copy[row.subject];
        return copy;
      }
      return { ...prev, [row.subject]: warning };
    });

    setDraftScores((prev) => {
      const curr = prev[row.subject] || {
        examStr: "",
        internalStr: "",
        absent: false,
      };
      const next = {
        ...prev,
        [row.subject]: {
          ...curr,
          [field]: cleanValue,
          absent: false,
        },
      };
      persistMarksDraft(next);
      return next;
    });
  };

  const toggleSubjectAbsent = (subject: string) => {
    if (isDeactivated) return;
    setRangeWarnings((prev) => {
      const copy = { ...prev };
      delete copy[subject];
      return copy;
    });
    setDraftScores((prev) => {
      const curr = prev[subject] || {
        examStr: "",
        internalStr: "",
        absent: false,
      };
      const nextAbsent = !curr.absent;
      const next = {
        ...prev,
        [subject]: {
          examStr: nextAbsent ? "" : curr.examStr,
          internalStr: nextAbsent ? "" : curr.internalStr,
          absent: nextAbsent,
        },
      };
      persistMarksDraft(next);
      return next;
    });
  };

  const handleSaveAllSubjects = () => {
    if (isDeactivated || !selectedStudentAdm || subjectEntries.length === 0) return;

    const entries: Array<{
      subject: string;
      examScore: number | null;
      internalScore: number | null;
      score: number | null;
      absent: boolean;
    }> = [];

    let hasAnyMarkOrAbsent = false;

    for (const row of subjectEntries) {
      const item = draftScores[row.subject] || {
        examStr: "",
        internalStr: "",
        absent: false,
      };

      if (item.absent) {
        hasAnyMarkOrAbsent = true;
        entries.push({
          subject: row.subject,
          examScore: null,
          internalScore: null,
          score: null,
          absent: true,
        });
        continue;
      }

      if (row.hasInternals) {
        const examTrim = item.examStr.trim();
        const intTrim = item.internalStr.trim();
        if (examTrim === "" && intTrim === "") {
          entries.push({
            subject: row.subject,
            examScore: null,
            internalScore: null,
            score: null,
            absent: false,
          });
          continue;
        }

        const examVal = examTrim === "" ? 0 : Number(examTrim);
        const intVal = intTrim === "" ? 0 : Number(intTrim);
        if (
          Number.isNaN(examVal) ||
          examVal < 0 ||
          examVal > row.examMax
        ) {
          toast({
            title: "Invalid Exam Marks",
            description: `${row.subject}: Exam marks must be between 0 and ${row.examMax}.`,
            variant: "destructive",
          });
          return;
        }
        if (
          Number.isNaN(intVal) ||
          intVal < 0 ||
          intVal > row.internalMax
        ) {
          toast({
            title: "Invalid Internal Marks",
            description: `${row.subject}: Internals must be between 0 and ${row.internalMax}.`,
            variant: "destructive",
          });
          return;
        }
        hasAnyMarkOrAbsent = true;
        const total = Math.round((examVal + intVal) * 10) / 10;
        entries.push({
          subject: row.subject,
          examScore: examVal,
          internalScore: intVal,
          score: total,
          absent: false,
        });
      } else {
        const scoreTrim = item.examStr.trim();
        if (scoreTrim === "") {
          entries.push({
            subject: row.subject,
            examScore: null,
            internalScore: null,
            score: null,
            absent: false,
          });
          continue;
        }
        const scoreVal = Number(scoreTrim);
        if (
          Number.isNaN(scoreVal) ||
          scoreVal < 0 ||
          scoreVal > row.maxMarks
        ) {
          toast({
            title: "Invalid Marks Entry",
            description: `${row.subject}: Marks must be between 0 and ${row.maxMarks}.`,
            variant: "destructive",
          });
          return;
        }
        hasAnyMarkOrAbsent = true;
        entries.push({
          subject: row.subject,
          examScore: scoreVal,
          internalScore: 0,
          score: scoreVal,
          absent: false,
        });
      }
    }

    const hadExistingSaved = subjectEntries.some((s) => s.alreadyEntered);
    if (!hasAnyMarkOrAbsent && !hadExistingSaved) {
      toast({
        title: "Nothing to Save",
        description: "Enter marks or mark AB for at least one subject.",
        variant: "destructive",
      });
      return;
    }

    const enteredCount = entries.filter(
      (item) => item.absent || item.score !== null
    ).length;
    setPendingSavePayload({ entries, enteredCount });
  };

  const handleConfirmSaveMarks = async () => {
    if (!pendingSavePayload || !selectedStudentAdm) return;
    setIsSaving(true);
    try {
      const res = await saveStudentAllSubjectMarks({
        examName,
        grade: effectiveGrade,
        section: effectiveSection,
        admissionNo: selectedStudentAdm,
        entries: pendingSavePayload.entries,
      });
      clearLocalErpDraft(user.username, "marks", marksDraftScopeKey);
      setDraftRestored(false);
      setPendingSavePayload(null);
      toast({
        title: "All Subject Marks Saved",
        description: `${selectedStudentObj?.studentName || selectedStudentAdm} (${examName}): saved ${res.savedCount} subject(s).`,
      });
      await loadStudentMarks();
    } catch (err) {
      if (isAccountDeactivatedError(err)) {
        setIsDeactivated(true);
        setPendingSavePayload(null);
      } else {
        toast({
          title: "Save Failed",
          description:
            err instanceof Error ? err.message : "Could not save student marks.",
          variant: "destructive",
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Strict exam matching: NEVER fall back to exams[0] when the chosen exam has no marks
  const activeExamCard: ErpProgressExamCard | undefined =
    progressData?.exams.find(
      (e) => e.examName.toLowerCase() === examName.toLowerCase()
    ) || undefined;

  const savedSubjectCount = subjectEntries.filter((s) => s.alreadyEntered).length;
  const publishedSet = new Set(progressData?.availableExams || []);

  const handleSendProgressWhatsApp = async () => {
    if (!progressData || !activeExamCard || isSharingPdf) return;
    const stu = progressData.student;
    const fallbackStu = classStudents.find(
      (s) => s.admissionNo === stu.admissionNo
    );
    const rawPhone = String(stu.phone || fallbackStu?.phone || "");
    const rawDigits = rawPhone.replace(/\D/g, "");
    if (!rawDigits || rawDigits.length < 10) {
      toast({
        title: "Parent Phone Missing",
        description: "No parent phone number registered for this student.",
        variant: "destructive",
      });
      return;
    }
    const cleanPhone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;

    setIsSharingPdf(true);
    try {
      const { base64, filename } = await buildProgressCardPdfBase64({
        student: stu,
        examCard: activeExamCard,
      });
      const method = await sharePdfOnWhatsApp({
        base64Data: base64,
        fileName: filename,
        phone: cleanPhone,
        caption: "Check your student marks",
      });
      if (method === "downloaded") {
        toast({
          title: `PDF Downloaded (${filename})`,
          description: "Attach this downloaded PDF in WhatsApp with message: Check your student marks",
        });
      }
    } catch (err) {
      toast({
        title: "WhatsApp PDF Share Failed",
        description:
          err instanceof Error ? err.message : "Could not share Progress Card PDF.",
        variant: "destructive",
      });
    } finally {
      setIsSharingPdf(false);
    }
  };

  return (
    <ErpLayout user={user} title="LEAP Marks Entry" showBack>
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
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 shadow-sm print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab("entry")}
          className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === "entry"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-700 hover:bg-slate-50"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Enter Student Marks</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("preview")}
          className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === "preview"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Award className="w-4 h-4" />
          <span>Progress Card Preview</span>
        </button>
      </div>

      {/* Selector Card (Exam, Class, Section, SELECT STUDENT) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5 print:hidden">
        {isTeacher && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] text-[11px] font-bold">
              <Lock className="w-3 h-3 text-amber-700" />
              Scope:{" "}
              {teacherGrade.toUpperCase() === "ALL" ? "All Classes" : teacherGrade} •{" "}
              {teacherSection === "ALL" ? "All Sections" : `Sec ${teacherSection}`}
            </span>
            {draftRestored && activeTab === "entry" && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                Draft restored
              </span>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Exam
            </label>
            <ErpSelect
              label="Select Exam"
              value={examName}
              onChange={setExamName}
              options={EXAM_OPTIONS.map((ex) => ({ value: ex, label: ex }))}
              className="px-2.5 py-2 text-xs font-bold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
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
                  : CLASS_OPTIONS.map((cls) => ({ value: cls, label: cls }))
              }
              className="px-2.5 py-2 text-xs font-bold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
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
                        label: `Sec ${effectiveSection}`,
                      },
                    ]
                  : SECTION_OPTIONS.map((sec) => ({
                      value: sec,
                      label: `Sec ${sec}`,
                    }))
              }
              className="px-2.5 py-2 text-xs font-bold"
            />
          </div>
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
            Select Student ({effectiveGrade} – Section {effectiveSection})
          </label>
          {isLoadingStudents ? (
            <div className="px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#244B3C]" />
              <span>Loading students...</span>
            </div>
          ) : classStudents.length === 0 ? (
            <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
              No active students in {effectiveGrade} – Section {effectiveSection}.
            </div>
          ) : (
            <ErpSelect
              label={`Select Student (${effectiveGrade} – Sec ${effectiveSection})`}
              value={selectedStudentAdm}
              onChange={setSelectedStudentAdm}
              searchable
              searchPlaceholder="Search student name, roll no, or admission no..."
              placeholder="Select student"
              options={classStudents.map((stu) => ({
                value: stu.admissionNo,
                badge: stu.rollNo ? String(stu.rollNo) : undefined,
                label: stu.studentName,
                subtitle: stu.admissionNo,
              }))}
              className="px-3 py-2.5 text-xs font-bold"
            />
          )}
        </div>

        {activeTab === "entry" && (
          <div className="bg-[#FDF6EC] border border-amber-200 rounded-xl px-3 py-2 flex items-center gap-2 text-xs font-bold text-[#244B3C]">
            <Info className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {examName.startsWith("FA")
                ? `${examName}: Subjects /25${isIitEligible(effectiveGrade, effectiveSection) ? " • IIT /75" : ""}`
                : `${examName}: Languages & Math/Soc/Comp (80+20=100) • Physics/Bio (40+10=50)${isIitEligible(effectiveGrade, effectiveSection) ? " • IIT /75" : ""}`}
            </span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 text-xs text-rose-700 font-medium flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!isLoadingStudents && classStudents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              No Active Students in {effectiveGrade} – Section {effectiveSection}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Add students in Student Directory first to enter exam marks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLocation("/students")}
            className="px-4 py-2 rounded-xl bg-[#244B3C] text-white text-xs font-bold"
          >
            Open Student Directory
          </button>
        </div>
      ) : activeTab === "entry" ? (
        isLoadingMarks || isLoadingStudents ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
            <span className="text-xs font-medium">
              Loading all eligible subjects...
            </span>
          </div>
        ) : (
          <>
            {/* Status Pill Strip */}
            <div className="flex items-center justify-between px-1">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${
                  savedSubjectCount > 0
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-[#FDF6EC] border-amber-200 text-amber-800"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {savedSubjectCount > 0
                  ? `${savedSubjectCount}/${subjectEntries.length} Subjects Saved`
                  : "New Entry"}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                {subjectEntries.length} Eligible Subject
                {subjectEntries.length === 1 ? "" : "s"}
              </span>
            </div>

            {/* All Eligible Subjects List for the Selected Student */}
            <div className="space-y-2.5 pb-24">
              {subjectEntries.map((row) => {
                const draft = draftScores[row.subject] || {
                  examStr: "",
                  internalStr: "",
                  absent: false,
                };

                const hasAnyInput = row.hasInternals
                  ? draft.examStr.trim() !== "" || draft.internalStr.trim() !== ""
                  : draft.examStr.trim() !== "";

                const examVal =
                  draft.examStr.trim() !== "" ? Number(draft.examStr) : 0;
                const intVal =
                  row.hasInternals && draft.internalStr.trim() !== ""
                    ? Number(draft.internalStr)
                    : 0;
                const totalScore =
                  !draft.absent &&
                  hasAnyInput &&
                  !Number.isNaN(examVal) &&
                  !Number.isNaN(intVal)
                    ? Math.round((examVal + intVal) * 10) / 10
                    : null;

                const pct =
                  totalScore !== null && row.maxMarks > 0
                    ? Math.round((totalScore / row.maxMarks) * 1000) / 10
                    : null;

                const liveGrade = draft.absent
                  ? "AB"
                  : pct !== null
                    ? calculateLeapGrade(pct)
                    : "—";

                return (
                  <div
                    key={row.subject}
                    className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-sm text-slate-900">
                            {row.subject}
                          </p>
                          {row.subject === "IIT" && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold">
                              IIT Track
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {getSubjectSchemeLabel(row)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!row.hasInternals && (
                          <input
                            type="number"
                            min={0}
                            max={row.maxMarks}
                            step="any"
                            disabled={draft.absent || isDeactivated}
                            value={draft.absent ? "" : draft.examStr}
                            onChange={(e) =>
                              updateSubjectField(
                                row,
                                "examStr",
                                e.target.value
                              )
                            }
                            placeholder={draft.absent ? "AB" : `/ ${row.maxMarks}`}
                            className={`w-16 h-10 px-2 rounded-xl border text-center text-sm font-bold outline-none ${
                              draft.absent
                                ? "bg-slate-100 border-slate-200 text-slate-400"
                                : "bg-[#F8FAFC] border-slate-300 text-slate-900 focus:border-[#244B3C]"
                            }`}
                          />
                        )}

                        {pct !== null && !draft.absent && (
                          <span className="text-[11px] font-bold text-slate-600 px-1">
                            {pct}%
                          </span>
                        )}

                        <span
                          className={`w-9 h-10 rounded-xl border flex items-center justify-center text-xs font-extrabold ${getGradeBadgeStyle(
                            liveGrade
                          )}`}
                        >
                          {liveGrade}
                        </span>

                        <button
                          type="button"
                          disabled={isDeactivated}
                          onClick={() => toggleSubjectAbsent(row.subject)}
                          className={`h-10 px-2.5 rounded-xl border text-xs font-extrabold transition-colors ${
                            draft.absent
                              ? "bg-rose-600 border-rose-600 text-white"
                              : "bg-slate-50 border-slate-300 text-slate-700 hover:bg-rose-50"
                          }`}
                        >
                          AB
                        </button>
                      </div>
                    </div>

                    {row.hasInternals && (
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 items-end">
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Exam (/{row.examMax})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={row.examMax}
                            step="any"
                            disabled={draft.absent || isDeactivated}
                            value={draft.absent ? "" : draft.examStr}
                            onChange={(e) =>
                              updateSubjectField(
                                row,
                                "examStr",
                                e.target.value
                              )
                            }
                            placeholder={
                              draft.absent ? "AB" : `0-${row.examMax}`
                            }
                            className={`w-full h-10 px-2.5 rounded-xl border text-center text-sm font-bold outline-none ${
                              draft.absent
                                ? "bg-slate-100 border-slate-200 text-slate-400"
                                : "bg-[#F8FAFC] border-slate-300 text-slate-900 focus:border-[#244B3C]"
                            }`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Internals (/{row.internalMax})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={row.internalMax}
                            step="any"
                            disabled={draft.absent || isDeactivated}
                            value={draft.absent ? "" : draft.internalStr}
                            onChange={(e) =>
                              updateSubjectField(
                                row,
                                "internalStr",
                                e.target.value
                              )
                            }
                            placeholder={
                              draft.absent ? "AB" : `0-${row.internalMax}`
                            }
                            className={`w-full h-10 px-2.5 rounded-xl border text-center text-sm font-bold outline-none ${
                              draft.absent
                                ? "bg-slate-100 border-slate-200 text-slate-400"
                                : "bg-[#F8FAFC] border-slate-300 text-slate-900 focus:border-[#244B3C]"
                            }`}
                          />
                        </div>
                        <div className="h-10 rounded-xl bg-[#FDF6EC] border border-amber-200 flex flex-col items-center justify-center">
                          <span className="text-[9px] font-bold uppercase text-slate-500 leading-none">
                            Total
                          </span>
                          <span className="text-xs font-extrabold text-[#244B3C] mt-0.5">
                            {draft.absent
                              ? "AB"
                              : totalScore !== null
                                ? `${totalScore}/${row.maxMarks}`
                                : `—/${row.maxMarks}`}
                          </span>
                        </div>
                      </div>
                    )}

                    {rangeWarnings[row.subject] && (
                      <p className="text-[11px] font-bold text-rose-600 pt-0.5">
                        {rangeWarnings[row.subject]}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Sticky Save All Subject Marks Button */}
            <div className="fixed bottom-16 left-0 right-0 px-4 pointer-events-none z-20">
              <div className="max-w-3xl mx-auto pointer-events-auto">
                <button
                  type="button"
                  disabled={isSaving || isDeactivated}
                  onClick={handleSaveAllSubjects}
                  className="w-full py-3.5 rounded-2xl bg-[#244B3C] hover:opacity-95 text-white text-sm font-bold shadow-lg flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Save</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )
      ) : (
        /* Tab 2: Student Progress Card Preview (Strict Exam Selection) */
        <div className="space-y-3 pb-6">
          {/* Exam Switcher Pills */}
          <div className="flex flex-wrap gap-1.5 print:hidden">
            {EXAM_OPTIONS.map((ex) => {
              const isPublished = publishedSet.has(ex);
              const isActive = examName === ex;
              return (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setExamName(ex)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors flex items-center gap-1.5 ${
                    isActive
                      ? "bg-[#244B3C] border-[#244B3C] text-white"
                      : isPublished
                        ? "bg-[#F0FDF4] border-emerald-300 text-emerald-800"
                        : "bg-white border-slate-200 text-slate-600"
                  }`}
                >
                  <span>{ex}</span>
                  {isPublished && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isActive ? "bg-amber-300" : "bg-emerald-600"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {isLoadingPreview || isLoadingStudents ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
              <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
              <span className="text-xs font-medium">
                Loading {examName} Progress Card...
              </span>
            </div>
          ) : !progressData || !activeExamCard ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2.5">
              <Award className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-900">
                No Marks Entered for {examName} Yet
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                {publishedSet.size > 0
                  ? `Marks are available for: ${Array.from(publishedSet).join(", ")}. Enter marks for ${examName} in Tab 1 or tap another exam above.`
                  : `Enter subject marks for ${examName} in Tab 1 to preview this student's Progress Card.`}
              </p>
            </div>
          ) : (
            <ProgressCardView
              student={progressData.student}
              examCard={activeExamCard}
              compactHeaderActionOnly
              onExportMessage={(msg) => toast({ title: msg })}
              onSendWhatsApp={handleSendProgressWhatsApp}
            />
          )}
        </div>
      )}
        </>
      )}

      <ErpConfirmModal
        isOpen={Boolean(pendingSavePayload)}
        title="Confirm Save Marks"
        description={`Save ${examName} subject marks for ${selectedStudentObj?.studentName || selectedStudentAdm}?`}
        summary={
          pendingSavePayload
            ? `${selectedStudentObj?.studentName || selectedStudentAdm} (${selectedStudentAdm})\n${effectiveGrade} • Section ${effectiveSection} • ${examName}\nSubjects entered: ${pendingSavePayload.enteredCount}/${subjectEntries.length}`
            : undefined
        }
        confirmLabel="Save"
        cancelLabel="Recheck"
        tone="save"
        isBusy={isSaving}
        onCancel={() => {
          if (!isSaving) setPendingSavePayload(null);
        }}
        onConfirm={handleConfirmSaveMarks}
      />
    </ErpLayout>
  );
}
