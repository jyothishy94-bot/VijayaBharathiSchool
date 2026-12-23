import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Award, Loader2, RefreshCw } from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { ProgressCardView } from "@/components/ProgressCardView";
import { useToast } from "@/hooks/use-toast";
import {
  ErpProgressExamCard,
  ErpStudentProgressResponse,
  ErpUser,
  fetchStudentProgressCard,
  getStoredErpToken,
  getStoredErpUser,
} from "@/lib/erpApi";

const ALL_EXAMS = ["FA-1", "FA-2", "SA-1", "FA-3", "FA-4", "SA-2"];

export default function ErpStudentMarks() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const [progressData, setProgressData] =
    useState<ErpStudentProgressResponse | null>(null);
  const [selectedExam, setSelectedExam] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role !== "parent" || !user.admissionNo) {
      setLocation("/marks");
    }
  }, [user, setLocation]);

  const loadProgress = useCallback(async () => {
    if (!user?.admissionNo) return;
    setIsLoading(true);
    setErrorMsg("");
    try {
      const data = await fetchStudentProgressCard(user.admissionNo);
      setProgressData(data);
      if (data.selectedExam) {
        setSelectedExam(data.selectedExam);
      } else if (data.availableExams.length > 0) {
        setSelectedExam(data.availableExams[0]);
      } else {
        setSelectedExam("FA-1");
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load marks progress."
      );
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadProgress();
  }, [loadProgress]);

  if (!user || user.role !== "parent") return null;

  const publishedSet = new Set(progressData?.availableExams || []);
  const activeCard: ErpProgressExamCard | undefined =
    progressData?.exams.find((e) => e.examName === selectedExam) || undefined;

  return (
    <ErpLayout user={user} title="Progress Card" showBack>
      {/* Exam Selector Pills */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5 print:hidden">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Select Examination
          </span>
          <button
            type="button"
            onClick={loadProgress}
            disabled={isLoading}
            className="w-8 h-8 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] flex items-center justify-center"
            aria-label="Refresh marks"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ALL_EXAMS.map((ex) => {
            const isPublished = publishedSet.has(ex);
            const isActive = selectedExam === ex;
            return (
              <button
                key={ex}
                type="button"
                onClick={() => setSelectedExam(ex)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 ${
                  isActive
                    ? "bg-[#244B3C] border-[#244B3C] text-white shadow-sm"
                    : isPublished
                      ? "bg-[#F0FDF4] border-emerald-300 text-emerald-800"
                      : "bg-slate-50 border-slate-200 text-slate-500"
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
      </div>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading progress card...</span>
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      ) : !activeCard || !progressData ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2.5">
          <Award className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="font-serif font-bold text-base text-slate-900">
            No Published Marks for {selectedExam || "Selected Exam"}
          </h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            {publishedSet.size > 0
              ? `Marks are available for: ${Array.from(publishedSet).join(", ")}. Tap one of those exam pills above.`
              : "Your official Progress Card will appear here as soon as subject teachers publish exam marks."}
          </p>
        </div>
      ) : (
        <ProgressCardView
          student={progressData.student}
          examCard={activeCard}
          onExportMessage={(msg) => toast({ title: msg })}
        />
      )}
    </ErpLayout>
  );
}
