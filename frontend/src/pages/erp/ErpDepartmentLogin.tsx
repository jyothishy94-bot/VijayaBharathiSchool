import React, { useState } from "react";
import { useLocation } from "wouter";
import { User, KeyRound, Eye, EyeOff, AlertCircle, Loader2 } from "lucide-react";
import {
  LeapCaptchaRow,
  LeapLoginScaffold,
  useNumberCaptcha,
} from "@/components/LeapCaptchaRow";
import { erpLoginStaff } from "@/lib/erpApi";

export default function ErpDepartmentLogin() {
  const [, setLocation] = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const captcha = useNumberCaptcha();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (!username.trim() || !password.trim()) {
      setErrorMsg("Please enter both Staff ID and Password.");
      return;
    }

    if (!captcha.verify()) {
      setErrorMsg("Incorrect captcha answer. Please try again.");
      captcha.refresh();
      return;
    }

    setIsLoading(true);
    try {
      await erpLoginStaff(username, password);
      setLocation("/home");
    } catch (err: any) {
      setErrorMsg(err.message || "Invalid Staff ID or password.");
      captcha.refresh();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LeapLoginScaffold subtitle="Department & Staff Login">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="text-center pb-1">
          <h2 className="font-serif text-lg font-bold text-[#244B3C]">DEPARTMENT LOGIN</h2>
          <p className="text-[11px] text-slate-500">
            Principal &amp; Teaching Staff Access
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
            <User className="w-3.5 h-3.5 text-[#244B3C]" />
            Staff ID
          </label>
          <input
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter Staff ID (e.g. principal)"
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#244B3C]" />
            Password
          </label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter Password"
              className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              aria-label="Toggle password visibility"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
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
          className="w-full py-3 rounded-xl bg-gradient-to-r from-[#244B3C] to-[#D9534F] hover:opacity-95 text-white font-bold text-sm tracking-wider uppercase shadow-md flex items-center justify-center gap-2 transition-opacity disabled:opacity-60"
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
