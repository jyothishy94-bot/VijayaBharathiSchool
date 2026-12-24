import React, { useEffect, useState } from "react";
import {
  Armchair,
  Check,
  CheckCircle2,
  AlertTriangle,
  Minus,
  Plus,
  RefreshCw,
  Save,
} from "lucide-react";
import {
  ClassSeatConfig,
  getBackendUrl,
  getIITSeatsConfig,
  SchoolIITSeatsConfig,
  SchoolSeatsConfig,
  subscribeToSeatsMap,
  updateClassSeats,
  updateIITSeatsConfig,
  VALID_CLASSES,
} from "@/lib/firebase";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { subscribeErpDataUpdated } from "@/lib/erpApi";
import { WebsiteSubShell } from "./WebsiteSubShell";

const SEAT_STATUSES = [
  "Admissions Open",
  "Seats Filling Fast",
  "House Full",
] as const;

const IIT_CLASSES = ["Class 6", "Class 7", "Class 8", "Class 9"] as const;

export default function WebsiteSeats() {
  const [seatsMap, setSeatsMap] = useState<SchoolSeatsConfig>({});
  const [localEdits, setLocalEdits] = useState<SchoolSeatsConfig>({});
  const [pendingChanges, setPendingChanges] = useState<Record<string, boolean>>({});
  const [isSyncing, setIsSyncing] = useState<Record<string, boolean>>({});

  const [iitSeatsMap, setIitSeatsMap] = useState<SchoolIITSeatsConfig>({});
  const [localIitEdits, setLocalIitEdits] = useState<SchoolIITSeatsConfig>({});
  const [pendingIitChanges, setPendingIitChanges] = useState<Record<string, boolean>>({});
  const [isIitSyncing, setIsIitSyncing] = useState<Record<string, boolean>>({});

  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });
  const [confirmSeatAction, setConfirmSeatAction] = useState<
    | null
    | { type: "class"; className: string }
    | { type: "iit"; className: string }
  >(null);

  useEffect(() => {
    const unsubscribe = subscribeToSeatsMap((config) => {
      setSeatsMap(config);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    setLocalEdits((prev) => {
      const merged = { ...prev };
      Object.entries(seatsMap).forEach(([cls, cfg]) => {
        if (!pendingChanges[cls]) {
          merged[cls] = { ...cfg };
        }
      });
      return merged;
    });
  }, [seatsMap, pendingChanges]);

  useEffect(() => {
    let active = true;
    const loadIit = async () => {
      try {
        const data = await getIITSeatsConfig();
        if (active) setIitSeatsMap(data);
      } catch {
        // Fallback handled in getIITSeatsConfig
      }
    };
    loadIit();
    const interval = setInterval(loadIit, 4000);
    const unsubscribeSync = subscribeErpDataUpdated(["seats"], () => {
      void loadIit();
      fetch(getBackendUrl("/api/seats"), { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data) setSeatsMap(data);
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      clearInterval(interval);
      unsubscribeSync();
    };
  }, []);

  useEffect(() => {
    setLocalIitEdits((prev) => {
      const merged = { ...prev };
      Object.entries(iitSeatsMap).forEach(([cls, cfg]) => {
        if (!pendingIitChanges[cls]) {
          merged[cls] = { ...cfg };
        }
      });
      return merged;
    });
  }, [iitSeatsMap, pendingIitChanges]);

  const updateSeatCountLocal = (className: string, nextCount: number) => {
    if (nextCount < 0) return;
    setLocalEdits((prev) => {
      const cur = prev[className] || { availableSeats: 0, status: "House Full" };
      let nextStatus = cur.status;
      if (nextCount === 0) {
        nextStatus = "House Full";
      } else if (nextCount <= 5 && cur.status === "House Full") {
        nextStatus = "Seats Filling Fast";
      } else if (
        nextCount > 5 &&
        (cur.status === "House Full" || cur.status === "Seats Filling Fast")
      ) {
        nextStatus = "Admissions Open";
      }
      return {
        ...prev,
        [className]: { availableSeats: nextCount, status: nextStatus },
      };
    });
    setPendingChanges((prev) => ({ ...prev, [className]: true }));
  };

  const updateSeatStatusLocal = (
    className: string,
    status: "Admissions Open" | "Seats Filling Fast" | "House Full"
  ) => {
    setLocalEdits((prev) => {
      const cur = prev[className] || { availableSeats: 0, status: "House Full" };
      return {
        ...prev,
        [className]: { ...cur, status },
      };
    });
    setPendingChanges((prev) => ({ ...prev, [className]: true }));
  };

  const handleApplyClass = async (className: string) => {
    const cfg = localEdits[className];
    if (!cfg) return;
    setIsSyncing((prev) => ({ ...prev, [className]: true }));
    setFeedback({ type: null, text: "" });
    try {
      await updateClassSeats(className, cfg.availableSeats, cfg.status);
      setPendingChanges((prev) => ({ ...prev, [className]: false }));
      setFeedback({
        type: "success",
        text: `Updated ${className} to ${cfg.availableSeats} seats (${cfg.status}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || `Failed to update ${className}.`,
      });
    } finally {
      setIsSyncing((prev) => ({ ...prev, [className]: false }));
    }
  };

  const updateIitTotalLocal = (className: string, nextTotal: number) => {
    if (nextTotal < 0) return;
    setLocalIitEdits((prev) => {
      const cur = prev[className] || { total: 10, allocated: 0 };
      return { ...prev, [className]: { ...cur, total: nextTotal } };
    });
    setPendingIitChanges((prev) => ({ ...prev, [className]: true }));
  };

  const handleApplyIit = async (className: string) => {
    const cfg = localIitEdits[className];
    if (!cfg) return;
    setIsIitSyncing((prev) => ({ ...prev, [className]: true }));
    setFeedback({ type: null, text: "" });
    try {
      await updateIITSeatsConfig(className, cfg.total, cfg.allocated);
      setPendingIitChanges((prev) => ({ ...prev, [className]: false }));
      setFeedback({
        type: "success",
        text: `Updated ${className} IIT Foundation capacity to ${cfg.total}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || `Failed to update ${className} IIT seats.`,
      });
    } finally {
      setIsIitSyncing((prev) => ({ ...prev, [className]: false }));
    }
  };

  return (
    <WebsiteSubShell title="Seat Count Manager" subtitle="Live Website Capacity">
      {feedback.text && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Class-wise Seat Availability Cards */}
      <div className="space-y-3">
        <div className="px-1">
          <h2 className="font-serif font-bold text-base text-slate-900">
            Class-wise Seat Availability
          </h2>
          <p className="text-xs text-slate-600">
            Adjust counts and tap Apply to sync immediately to the website.
          </p>
        </div>

        {VALID_CLASSES.map((className) => {
          const cfg: ClassSeatConfig = localEdits[className] || {
            availableSeats: 0,
            status: "House Full",
          };
          const syncing = isSyncing[className] || false;
          const hasPending = pendingChanges[className] || false;

          return (
            <div
              key={className}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#E3F2FD] text-[#0284C7] flex items-center justify-center">
                    <Armchair className="w-4 h-4" />
                  </div>
                  <span className="font-bold text-sm text-slate-900">{className}</span>
                </div>

                {/* Stepper */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={cfg.availableSeats <= 0 || syncing}
                    onClick={() =>
                      updateSeatCountLocal(className, cfg.availableSeats - 1)
                    }
                    className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-40"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    value={cfg.availableSeats}
                    disabled={syncing}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      updateSeatCountLocal(className, isNaN(val) ? 0 : val);
                    }}
                    className="w-12 text-center py-1 bg-slate-50 border border-slate-200 rounded-lg text-sm font-bold text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() =>
                      updateSeatCountLocal(className, cfg.availableSeats + 1)
                    }
                    className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {SEAT_STATUSES.map((st) => {
                    const active = cfg.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={syncing}
                        onClick={() => updateSeatStatusLocal(className, st)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                          active
                            ? st === "Admissions Open"
                              ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                              : st === "Seats Filling Fast"
                                ? "bg-amber-50 border-amber-300 text-amber-700"
                                : "bg-rose-50 border-rose-300 text-rose-700"
                            : "bg-slate-50 border-slate-200 text-slate-500"
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!hasPending || syncing}
                  onClick={() => setConfirmSeatAction({ type: "class", className })}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                    hasPending
                      ? "bg-[#244B3C] text-white shadow-sm"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {syncing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : hasPending ? (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Apply</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Synced</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* IIT Foundation Seats */}
      <div className="space-y-3 pt-2">
        <div className="px-1">
          <h2 className="font-serif font-bold text-base text-slate-900">
            IIT Foundation Track Seats
          </h2>
          <p className="text-xs text-slate-600">
            Total seat capacity for Class 6–9 IIT Foundation tracks.
          </p>
        </div>

        {IIT_CLASSES.map((className) => {
          const cfg = localIitEdits[className] || { total: 10, allocated: 0 };
          const syncing = isIitSyncing[className] || false;
          const hasPending = pendingIitChanges[className] || false;
          const status =
            cfg.total <= cfg.allocated
              ? "House Full"
              : cfg.total - cfg.allocated <= 5
                ? "Seats Filling Fast"
                : "Admissions Open";

          return (
            <div
              key={`${className}-iit`}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3"
            >
              <div>
                <p className="font-bold text-sm text-slate-900">{className} IIT</p>
                <p className="text-[11px] text-slate-500">
                  Allocated: {cfg.allocated} • {status}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={cfg.total <= 0 || syncing}
                    onClick={() => updateIitTotalLocal(className, cfg.total - 1)}
                    className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-40"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    value={cfg.total}
                    disabled={syncing}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      updateIitTotalLocal(className, isNaN(val) ? 0 : val);
                    }}
                    className="w-11 text-center py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => updateIitTotalLocal(className, cfg.total + 1)}
                    className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!hasPending || syncing}
                  onClick={() => setConfirmSeatAction({ type: "iit", className })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 ${
                    hasPending
                      ? "bg-[#244B3C] text-white shadow-sm"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {syncing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : hasPending ? (
                    <span>Apply</span>
                  ) : (
                    <span>Synced</span>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <ErpConfirmModal
        isOpen={Boolean(confirmSeatAction)}
        title={
          confirmSeatAction?.type === "iit"
            ? "Update IIT Foundation Seats?"
            : "Update Class Seat Availability?"
        }
        description="This immediately updates the live seat count shown on the public school website."
        summary={
          confirmSeatAction?.type === "class"
            ? (() => {
                const cfg = localEdits[confirmSeatAction.className];
                return cfg
                  ? `${confirmSeatAction.className}: ${cfg.availableSeats} seats (${cfg.status})`
                  : confirmSeatAction.className;
              })()
            : confirmSeatAction?.type === "iit"
              ? (() => {
                  const cfg = localIitEdits[confirmSeatAction.className];
                  return cfg
                    ? `${confirmSeatAction.className} IIT: total capacity ${cfg.total} (allocated ${cfg.allocated})`
                    : `${confirmSeatAction.className} IIT`;
                })()
              : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="save"
        isBusy={
          confirmSeatAction?.type === "class"
            ? Boolean(isSyncing[confirmSeatAction.className])
            : confirmSeatAction?.type === "iit"
              ? Boolean(isIitSyncing[confirmSeatAction.className])
              : false
        }
        onCancel={() => setConfirmSeatAction(null)}
        onConfirm={async () => {
          if (!confirmSeatAction) return;
          if (confirmSeatAction.type === "class") {
            await handleApplyClass(confirmSeatAction.className);
          } else {
            await handleApplyIit(confirmSeatAction.className);
          }
          setConfirmSeatAction(null);
        }}
      />
    </WebsiteSubShell>
  );
}
