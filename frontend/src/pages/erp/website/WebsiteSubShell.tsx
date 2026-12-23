import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpUser, getStoredErpToken, getStoredErpUser } from "@/lib/erpApi";

interface WebsiteSubShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function WebsiteSubShell({ title, subtitle, children }: WebsiteSubShellProps) {
  const [, setLocation] = useLocation();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role === "parent") {
      setLocation("/home");
    }
  }, [user, setLocation]);

  if (!user || user.role === "parent") return null;

  return (
    <ErpLayout user={user} title={title} showBack backTo="/website-settings">
      {/* Bright LEAP-style Sub-page Top Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-sm flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setLocation("/website-settings")}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#244B3C] hover:opacity-80 transition-opacity"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Website Settings</span>
        </button>
        {subtitle && (
          <span className="text-[11px] font-medium text-slate-500 truncate">
            {subtitle}
          </span>
        )}
      </div>

      {user.role !== "principal" ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2 shadow-sm">
          <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h2 className="font-serif font-bold text-base text-slate-900">
            Principal Access Required
          </h2>
          <p className="text-xs text-slate-600 max-w-xs mx-auto leading-relaxed">
            Website Settings are restricted to the Principal / Admin account. Sign in with the Principal ID to manage website tools.
          </p>
        </div>
      ) : (
        children
      )}
    </ErpLayout>
  );
}
