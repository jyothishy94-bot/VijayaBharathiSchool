import React, { useEffect, useState } from "react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";

interface AppBootSplashProps {
  onComplete: () => void;
}

export function AppBootSplash({ onComplete }: AppBootSplashProps) {
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    const t1 = setTimeout(() => setProgress(62), 250);
    const t2 = setTimeout(() => setProgress(100), 850);
    const t3 = setTimeout(() => onComplete(), 1400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [onComplete]);

  return (
    <div className="fixed inset-0 z-[100] bg-[#FDF6EC] flex flex-col items-center justify-between px-6 py-12 select-none">
      <div className="w-full max-w-xs flex-grow flex flex-col items-center justify-center text-center">
        <div className="w-28 h-28 rounded-3xl bg-white shadow-lg border border-amber-200/80 p-2.5 flex items-center justify-center mb-6">
          <img
            src={schoolLogo}
            alt="Vijaya Bharathi School Logo"
            className="w-full h-full object-contain rounded-2xl"
          />
        </div>

        <h1 className="font-serif text-2xl font-bold text-[#244B3C] tracking-tight">
          Vijaya Bharathi ERP
        </h1>
        <p className="text-xs font-medium text-slate-600 mt-1.5 leading-relaxed">
          Vijaya Bharathi English Medium High School, Madanapalle
        </p>

        {/* Smooth Progress Bar */}
        <div className="w-52 h-1.5 bg-amber-200/70 rounded-full overflow-hidden mt-8">
          <div
            className="h-full bg-[#244B3C] rounded-full transition-all duration-700 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="text-[11px] font-medium text-slate-500 mt-2.5">
          Initializing campus portal...
        </span>
      </div>

      <p className="text-[11px] font-semibold text-[#244B3C]/70 tracking-wide">
        v1.0.0
      </p>
    </div>
  );
}
