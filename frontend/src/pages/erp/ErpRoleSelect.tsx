import React from "react";
import { useLocation } from "wouter";
import { GraduationCap, Briefcase } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";

export default function ErpRoleSelect() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen bg-[#FDF6EC] flex flex-col justify-between font-sans select-none relative overflow-hidden">
      {/* Subtle geometric accents */}
      <div className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-amber-200/30" />
      <div className="pointer-events-none absolute bottom-24 -left-16 w-44 h-44 rounded-full bg-[#244B3C]/10" />

      <div className="flex-grow flex flex-col items-center justify-center px-6 py-10 relative z-10 w-full max-w-md mx-auto">
        {/* School Logo & Title */}
        <div className="flex flex-col items-center text-center mb-10">
          <div className="w-24 h-24 rounded-3xl bg-white shadow-lg border border-amber-200/80 p-2 mb-4">
            <img
              src={schoolLogo}
              alt="Vijaya Bharathi School Logo"
              className="w-full h-full object-contain rounded-2xl"
            />
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#244B3C] tracking-tight">
            Vijaya Bharathi ERP
          </h1>
          <p className="text-sm font-semibold text-slate-700 mt-1">
            Vijaya Bharathi English Medium High School
          </p>
          <span className="text-xs font-medium text-amber-700 uppercase tracking-widest mt-0.5">
            Madanapalle
          </span>
        </div>

        {/* Two Horizontal Ribbon-Style Role Cards */}
        <div className="w-full flex flex-col gap-5">
          {/* 1. STUDENT Ribbon Card */}
          <button
            type="button"
            onClick={() => setLocation("/login/student")}
            className="w-full relative flex items-center justify-between bg-[#FDE4B8] hover:brightness-98 active:scale-[0.99] rounded-2xl p-4 pr-7 shadow-md border border-amber-300/70 transition-all overflow-hidden text-left"
          >
            {/* Folded Ribbon Edge */}
            <div
              className="absolute right-0 top-0 bottom-0 w-4 bg-[#F59E0B]"
              aria-hidden="true"
            />
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-white shadow-sm border-2 border-[#F59E0B] flex items-center justify-center text-[#D97706] shrink-0">
                <GraduationCap className="w-7 h-7" />
              </div>
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-amber-800/80">
                  Parent &amp; Student
                </span>
                <span className="block text-xl font-extrabold uppercase tracking-wide text-[#244B3C]">
                  STUDENT
                </span>
              </div>
            </div>
          </button>

          {/* 2. DEPARTMENT Ribbon Card */}
          <button
            type="button"
            onClick={() => setLocation("/login/department")}
            className="w-full relative flex items-center justify-between bg-[#FAD2CC] hover:brightness-98 active:scale-[0.99] rounded-2xl p-4 pr-7 shadow-md border border-rose-300/70 transition-all overflow-hidden text-left"
          >
            {/* Folded Ribbon Edge */}
            <div
              className="absolute right-0 top-0 bottom-0 w-4 bg-[#F27D72]"
              aria-hidden="true"
            />
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-white shadow-sm border-2 border-[#F27D72] flex items-center justify-center text-[#D9534F] shrink-0">
                <Briefcase className="w-7 h-7" />
              </div>
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-rose-900/75">
                  Principal &amp; Staff
                </span>
                <span className="block text-xl font-extrabold uppercase tracking-wide text-[#244B3C]">
                  DEPARTMENT
                </span>
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Bottom Pinned Chalkboard-Green Bar */}
      <footer className="bg-[#244B3C] text-white text-center py-3.5 px-4 shadow-inner">
        <p className="text-xs font-semibold tracking-wide">
          Vijaya Bharathi EM High School, Madanapalle
        </p>
      </footer>
    </div>
  );
}
