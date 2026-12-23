import React, { useCallback, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, RefreshCw } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";

export interface NumberCaptchaChallenge {
  mode: "Greatest" | "Smallest";
  numbers: number[];
  answer: number;
}

export function generateNumberCaptcha(): NumberCaptchaChallenge {
  const picked = new Set<number>();
  while (picked.size < 3) {
    picked.add(Math.floor(Math.random() * 89) + 10);
  }
  const numbers = Array.from(picked);
  const mode: "Greatest" | "Smallest" = Math.random() > 0.35 ? "Greatest" : "Smallest";
  const answer = mode === "Greatest" ? Math.max(...numbers) : Math.min(...numbers);
  return { mode, numbers, answer };
}

export function useNumberCaptcha() {
  const [challenge, setChallenge] = useState<NumberCaptchaChallenge>(() => generateNumberCaptcha());
  const [input, setInput] = useState("");

  const refresh = useCallback(() => {
    setChallenge(generateNumberCaptcha());
    setInput("");
  }, []);

  const verify = useCallback(() => {
    return Number(input.trim()) === challenge.answer;
  }, [input, challenge.answer]);

  return { challenge, input, setInput, refresh, verify };
}

interface LeapCaptchaRowProps {
  challenge: NumberCaptchaChallenge;
  value: string;
  onChange: (val: string) => void;
  onRefresh: () => void;
}

export function LeapCaptchaRow({
  challenge,
  value,
  onChange,
  onRefresh,
}: LeapCaptchaRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 bg-[#FDF6EC] border border-amber-200/80 rounded-xl px-3 py-2">
        <span className="text-xs font-bold text-[#244B3C] tracking-tight">
          {challenge.mode}: {challenge.numbers.join(", ")}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          className="p-1 rounded-lg text-[#244B3C] hover:bg-amber-200/50 transition-colors"
          aria-label="Refresh captcha"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
      <input
        type="number"
        inputMode="numeric"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Enter ${challenge.mode.toLowerCase()} number`}
        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none transition-colors"
      />
    </div>
  );
}

interface LeapLoginScaffoldProps {
  subtitle: string;
  children: React.ReactNode;
}

export function LeapLoginScaffold({ subtitle, children }: LeapLoginScaffoldProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[#244B3C] font-sans select-none relative overflow-hidden">
      {/* Top Cream Header Section */}
      <div className="bg-[#FDF6EC] pt-6 pb-10 px-5 relative">
        <Link href="/">
          <button
            type="button"
            className="w-10 h-10 rounded-full bg-white border border-amber-200/80 shadow-sm flex items-center justify-center text-[#244B3C] hover:bg-amber-50 transition-colors"
            aria-label="Back to role selection"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        </Link>

        <div className="flex flex-col items-center text-center mt-2">
          <div className="w-20 h-20 rounded-2xl bg-white shadow-md border border-amber-200/80 p-1.5 mb-3">
            <img
              src={schoolLogo}
              alt="Vijaya Bharathi School Logo"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <h1 className="font-serif text-xl font-bold text-[#244B3C]">Vijaya Bharathi ERP</h1>
          <p className="text-xs font-semibold text-amber-700 mt-0.5">{subtitle}</p>
        </div>

        {/* Scalloped Wave Divider into Chalkboard Green */}
        <svg
          viewBox="0 0 400 28"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 w-full h-7 text-[#244B3C]"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M0,14 C33,28 66,0 100,14 C133,28 166,0 200,14 C233,28 266,0 300,14 C333,28 366,0 400,14 L400,28 L0,28 Z"
          />
        </svg>
      </div>

      {/* Chalkboard-Green Lower Area + Floating Notebook Card */}
      <div className="flex-grow px-5 py-6 flex flex-col items-center justify-center relative">
        {/* Subtle chalk line-art accent */}
        <div className="pointer-events-none absolute inset-x-0 bottom-8 flex justify-between px-8 opacity-10 text-white text-xs font-serif">
          <span>a² + b² = c²</span>
          <span>Knowledge • Discipline</span>
        </div>

        <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 relative pl-8 pr-6 py-7">
          {/* Notebook Binder Dots */}
          <div
            className="absolute left-2.5 top-8 bottom-8 flex flex-col justify-between items-center pointer-events-none"
            aria-hidden="true"
          >
            {Array.from({ length: 7 }).map((_, idx) => (
              <span
                key={idx}
                className="w-2.5 h-2.5 rounded-full bg-slate-200 border border-slate-300"
              />
            ))}
          </div>

          {children}
        </div>

        <p className="text-xs font-semibold text-white/75 mt-5 tracking-wider">v1.0.0</p>
      </div>
    </div>
  );
}
