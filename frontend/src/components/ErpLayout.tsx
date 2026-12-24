import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, ArrowLeft, Bell, Power } from "lucide-react";
import {
  ERP_DEACTIVATED_EVENT,
  ErpUser,
  erpLogoutAsync,
} from "@/lib/erpApi";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { ErpAiAssistant } from "@/components/ErpAiAssistant";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";

interface ErpLayoutProps {
  user: ErpUser;
  title?: string;
  showBack?: boolean;
  backTo?: string;
  noticeCount?: number;
  children: React.ReactNode;
}

export function ErpLayout({
  user,
  title,
  showBack = false,
  backTo = "/home",
  noticeCount = 0,
  children,
}: ErpLayoutProps) {
  const [location, setLocation] = useLocation();
  const isHome = location === "/home" || location === "/";
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isDeactivatedBanner, setIsDeactivatedBanner] = useState(false);

  useEffect(() => {
    const onDeactivated = () => {
      setIsDeactivatedBanner(true);
    };
    window.addEventListener(ERP_DEACTIVATED_EVENT, onDeactivated);
    return () => {
      window.removeEventListener(ERP_DEACTIVATED_EVENT, onDeactivated);
    };
  }, []);

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await erpLogoutAsync();
      setShowLogoutConfirm(false);
      setLocation("/");
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleBellClick = () => {
    setLocation("/notices");
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col font-sans antialiased">
      {/* Top Chalkboard-Green App Bar */}
      <header className="sticky top-0 z-30 bg-[#244B3C] text-white px-4 py-3 shadow-md">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {(showBack || !isHome) && (
              <button
                type="button"
                onClick={() => setLocation(backTo)}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <img
              src={schoolLogo}
              alt="Vijaya Bharathi ERP"
              className="w-9 h-9 rounded-xl object-contain bg-white p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-serif font-bold text-base leading-tight truncate">
                {title || "Vijaya Bharathi ERP"}
              </h1>
              <p className="text-[11px] text-amber-300 font-medium truncate">
                Madanapalle
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleBellClick}
              className="relative w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              aria-label="School notices"
            >
              <Bell className="w-4 h-4" />
              {noticeCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-[10px] font-bold flex items-center justify-center">
                  {noticeCount > 9 ? "9+" : noticeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="w-9 h-9 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 flex items-center justify-center transition-colors"
              aria-label="Logout"
              title="Logout"
            >
              <Power className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Mobile Content */}
      <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-4 flex flex-col gap-4">
        {isDeactivatedBanner && (
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex items-start gap-2.5 text-amber-950 shadow-sm">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold">Account Deactivated by Principal</p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Account deactivated by Principal. All entries saved earlier are safe, and your unsaved work is kept as a draft on this device.
              </p>
            </div>
          </div>
        )}
        {children}
      </main>

      {/* Bottom Pinned Chalkboard-Green Footer */}
      <footer className="sticky bottom-0 z-20 bg-[#244B3C] text-white text-center py-2.5 px-4 shadow-inner">
        <p className="text-[11px] font-semibold tracking-wide">
          Vijaya Bharathi English Medium High School
        </p>
      </footer>

      <ErpConfirmModal
        isOpen={showLogoutConfirm}
        title="Confirm Logout"
        description="Log out of Vijaya Bharathi ERP?"
        summary={`${user.name} (${user.role === "principal" ? "Principal" : user.role === "teacher" ? "Class Teacher" : "Student"})`}
        confirmLabel="Logout"
        cancelLabel="Cancel"
        tone="logout"
        isBusy={isLoggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />

      {(user.role === "principal" || user.role === "teacher") && (
        <ErpAiAssistant user={user} />
      )}
    </div>
  );
}
