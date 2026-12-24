import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  Users,
  CalendarCheck,
  Award,
  IndianRupee,
  Globe,
  User,
  ChevronRight,
  Bell,
  Loader2,
  ClipboardCheck,
  UserCog,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import {
  ErpSummary,
  ErpUser,
  getErpMe,
  getStoredErpToken,
  getStoredErpUser,
  subscribeErpDataUpdated,
} from "@/lib/erpApi";
import { fetchNotices, SchoolNotice } from "@/lib/firebase";

const ROLE_DISPLAY: Record<string, string> = {
  principal: "Principal",
  teacher: "Class Teacher",
  parent: "Student",
};

export default function ErpHome() {
  const [, setLocation] = useLocation();
  const [user, setUser] = useState<ErpUser | null>(() => getStoredErpUser());
  const [summary, setSummary] = useState<ErpSummary>({});
  const [notices, setNotices] = useState<SchoolNotice[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!getStoredErpToken()) {
      setLocation("/");
      return;
    }

    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const [meRes, noticeRes] = await Promise.all([
          getErpMe(),
          fetchNotices().catch(() => [] as SchoolNotice[]),
        ]);
        if (cancelled) return;
        setUser(meRes.user);
        setSummary(meRes.summary || {});
        setNotices(noticeRes.slice(0, 5));
      } catch {
        if (!cancelled && !getStoredErpToken()) {
          setLocation("/");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();
    const unsubscribe = subscribeErpDataUpdated(
      ["attendance", "students", "fees", "marks", "notices", "seats", "settings"],
      () => {
        if (!cancelled) {
          void load();
        }
      }
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [setLocation]);

  if (!user) return null;

  const tickerText =
    notices.length > 0
      ? `*** ${notices[0].title}: ${notices[0].content || notices[0].description || ""} ***`
      : "*** Welcome to Vijaya Bharathi ERP ***";

  const teacherTiles = [
    {
      label: "Attendance",
      path: "/attendance",
      bg: "bg-[#FDE8E8]",
      iconBg: "bg-[#E11D48]",
      icon: CalendarCheck,
    },
    {
      label: "Marks Entry",
      path: "/marks",
      bg: "bg-[#F5F7DC]",
      iconBg: "bg-[#65A30D]",
      icon: Award,
    },
    {
      label: "Fee Ledger",
      path: "/fees",
      bg: "bg-[#E8E5EC]",
      iconBg: "bg-[#6D28D9]",
      icon: IndianRupee,
    },
    {
      label: "Notices",
      path: "/notices",
      bg: "bg-[#E3F2FD]",
      iconBg: "bg-[#0284C7]",
      icon: Bell,
    },
  ];

  const principalTiles = [
    {
      label: "Students",
      path: "/students",
      bg: "bg-[#FFF5EB]",
      iconBg: "bg-[#EA580C]",
      icon: Users,
    },
    ...teacherTiles,
    {
      label: "Teacher Logins",
      path: "/teachers",
      bg: "bg-[#FEF3C7]",
      iconBg: "bg-[#D97706]",
      icon: UserCog,
    },
    {
      label: "Website Settings",
      path: "/website-settings",
      bg: "bg-[#E6EBD8]",
      iconBg: "bg-[#244B3C]",
      icon: Globe,
    },
  ];

  const studentItems = [
    {
      label: "Student Profile",
      path: "/profile",
      bg: "bg-[#E3ECFA]",
      iconBg: "bg-[#1d4ed8]",
      icon: User,
    },
    {
      label: "View Attendance",
      path: "/attendance-view",
      bg: "bg-[#DFD5D8]",
      iconBg: "bg-[#9F1239]",
      icon: ClipboardCheck,
    },
    {
      label: "View Marks",
      path: "/marks-view",
      bg: "bg-[#E6E8CE]",
      iconBg: "bg-[#4D7C0F]",
      icon: Award,
    },
    {
      label: "Fee Ledger",
      path: "/fees-view",
      bg: "bg-[#F3E2EE]",
      iconBg: "bg-[#BE185D]",
      icon: IndianRupee,
    },
    {
      label: "Notice Board",
      path: "/notices",
      bg: "bg-[#E3F2FD]",
      iconBg: "bg-[#0284C7]",
      icon: Bell,
    },
  ];

  const subIdentity =
    user.role === "parent"
      ? `${user.assignedGrade || "Class"} - Section ${user.assignedSection || "A"} • ${user.admissionNo}`
      : user.assignedGrade
        ? `${user.assignedGrade} - Section ${user.assignedSection}`
        : user.title || "Vijaya Bharathi EM High School";

  if (user.role === "teacher") {
    const classBadge = user.assignedGrade
      ? `${user.assignedGrade}${user.assignedSection ? ` • Sec ${user.assignedSection}` : ""}`
      : "";

    return (
      <ErpLayout user={user} noticeCount={notices.length}>
        {/* Minimal Teacher Greeting Header */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Welcome
            </p>
            <h2 className="font-serif font-bold text-lg text-slate-900 truncate">
              {user.name}
            </h2>
          </div>
          {classBadge && (
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#244B3C] text-white shrink-0">
              {classBadge}
            </span>
          )}
        </div>

        {/* 4 Clean Teacher Action Cards */}
        <div className="grid grid-cols-2 gap-3.5">
          {teacherTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.path}
                type="button"
                onClick={() => setLocation(tile.path)}
                className={`${tile.bg} rounded-2xl p-4 h-36 border border-black/5 shadow-sm flex flex-col justify-between active:scale-[0.98] transition-transform text-left`}
              >
                <div
                  className={`w-11 h-11 rounded-full ${tile.iconBg} text-white flex items-center justify-center shadow-sm`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="self-end text-right font-bold text-sm text-slate-900 leading-tight">
                  {tile.label}
                </span>
              </button>
            );
          })}
        </div>
      </ErpLayout>
    );
  }

  return (
    <ErpLayout user={user} noticeCount={notices.length}>
      {/* Profile Banner Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-full bg-[#244B3C]/10 border border-[#244B3C]/20 flex items-center justify-center text-[#244B3C] shrink-0">
            <User className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif font-bold text-base text-slate-900 truncate">
              {user.name}
            </h2>
            <p className="text-xs text-slate-600 truncate">{subIdentity}</p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#244B3C] text-white shrink-0">
          {ROLE_DISPLAY[user.role] || user.role}
        </span>
      </div>

      {/* Live Notice Ticker */}
      <button
        type="button"
        onClick={() => setLocation("/notices")}
        className="w-full text-left bg-rose-50 hover:bg-rose-100/70 border border-rose-200/80 rounded-xl px-3.5 py-2 overflow-hidden transition-colors"
      >
        <p className="text-xs font-bold text-rose-700 truncate">{tickerText}</p>
      </button>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading modules...</span>
        </div>
      ) : user.role === "parent" ? (
        /* Student Home List: 5 full-width pastel horizontal cards */
        <div className="flex flex-col gap-3">
          {studentItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => setLocation(item.path)}
                className={`${item.bg} w-full rounded-2xl p-4 border border-black/5 shadow-sm flex items-center justify-between gap-4 active:scale-[0.99] transition-transform text-left`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-11 h-11 rounded-full ${item.iconBg} text-white flex items-center justify-center shadow-sm shrink-0`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="font-bold text-sm sm:text-base text-slate-900">
                    {item.label}
                  </span>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-700 shrink-0" />
              </button>
            );
          })}
        </div>
      ) : (
        /* Principal Home Grid: 2-column pastel cards with circular icon badges & bottom-right labels */
        <>
          <div className="grid grid-cols-2 gap-3.5">
            {principalTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.path}
                  type="button"
                  onClick={() => setLocation(tile.path)}
                  className={`${tile.bg} rounded-2xl p-4 h-32 border border-black/5 shadow-sm flex flex-col justify-between active:scale-[0.98] transition-transform text-left`}
                >
                  <div
                    className={`w-11 h-11 rounded-full ${tile.iconBg} text-white flex items-center justify-center shadow-sm`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="self-end text-right font-bold text-sm text-slate-900 leading-tight">
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Real Student Count Strip */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-lg font-bold text-[#244B3C]">{summary.activeStudents ?? 0}</p>
              <p className="text-[10px] font-semibold text-slate-500 uppercase">Students</p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-lg font-bold text-[#1d4ed8]">{summary.classesCovered ?? 0}</p>
              <p className="text-[10px] font-semibold text-slate-500 uppercase">Classes</p>
            </div>
            <div>
              <p className="text-lg font-bold text-amber-600">
                {summary.iitStudents ?? summary.streamCounts?.IIT ?? summary.streamCounts?.IIT_FOUNDATION ?? 0}
              </p>
              <p className="text-[10px] font-semibold text-slate-500 uppercase">IIT</p>
            </div>
          </div>
        </>
      )}
    </ErpLayout>
  );
}
