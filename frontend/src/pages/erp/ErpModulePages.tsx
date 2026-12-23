import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  User,
  Hash,
  Calendar,
  GraduationCap,
  Phone,
  MapPin,
  Loader2,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import {
  ErpStudent,
  ErpUser,
  getErpMe,
  getStoredErpToken,
  getStoredErpUser,
  isIitEligible,
} from "@/lib/erpApi";

function useErpAuthGuard() {
  const [, setLocation] = useLocation();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
    }
  }, [user, setLocation]);

  return user;
}

export function ErpStudentProfilePage() {
  const user = useErpAuthGuard();
  const [student, setStudent] = useState<ErpStudent | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    getErpMe()
      .then((res) => setStudent(res.summary?.student || null))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) return null;

  return (
    <ErpLayout user={user} title="Student Profile" showBack>
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs">Loading profile...</span>
        </div>
      ) : !student ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
          Student profile details unavailable.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="bg-[#244B3C] text-white px-5 py-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">
                Student ID Card
              </p>
              <h2 className="font-serif text-xl font-bold">{student.studentName}</h2>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500 text-white">
              {student.status}
            </span>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-[#244B3C]" /> Admission No.
              </span>
              <p className="font-mono font-bold text-slate-900 mt-1 text-sm">{student.admissionNo}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#244B3C]" /> Date of Birth
              </span>
              <p className="font-semibold text-slate-900 mt-1 text-sm">{student.birthDate}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5 text-[#244B3C]" /> Class &amp; Section
              </span>
              <p className="font-semibold text-slate-900 mt-1 text-sm">
                {student.grade} – Section {student.section} (Roll {student.rollNo || "—"})
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-[#244B3C]" /> Guardian
              </span>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <p className="font-semibold text-slate-900 text-sm">
                  {student.guardianName || "—"}
                </p>
                {isIitEligible(student.grade, student.section) && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                    IIT
                  </span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#244B3C]" /> Registered Phone
              </span>
              <p className="font-semibold text-slate-900 mt-1 text-sm">{student.phone || "—"}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#244B3C]" /> Address
              </span>
              <p className="font-semibold text-slate-900 mt-1 text-sm">{student.address || "—"}</p>
            </div>
          </div>
        </div>
      )}
    </ErpLayout>
  );
}
