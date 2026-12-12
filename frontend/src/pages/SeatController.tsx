import React, { useState, useEffect } from "react";
import { Armchair, Plus, Minus, CheckCircle2, AlertTriangle, RefreshCw, Cloud, CloudOff, Save, Check, Lock, Unlock } from "lucide-react";
import {
  subscribeToSeatsMap,
  updateClassSeats,
  updateIITSeatsConfig,
  subscribeToAppSettings,
  updateAdmissionsOpenStatus,
  isFirebaseConfigured,
  VALID_CLASSES,
  SchoolSeatsConfig,
  ClassSeatConfig,
  getBackendUrl
} from "@/lib/firebase";

export interface IITClassConfig {
  total: number;
  allocated: number;
}

export interface SchoolIITSeatsConfig {
  [className: string]: IITClassConfig;
}

export function SeatController() {
  const [seatsMap, setSeatsMap] = useState<SchoolSeatsConfig>({});
  const [localEdits, setLocalEdits] = useState<SchoolSeatsConfig>({});
  const [pendingChanges, setPendingChanges] = useState<{ [className: string]: boolean }>({});
  const [isSyncing, setIsSyncing] = useState<{ [key: string]: boolean }>({});
  
  // IIT seats state
  const [iitSeatsMap, setIITSeatsMap] = useState<SchoolIITSeatsConfig>({});
  const [localIITEdits, setLocalIITEdits] = useState<SchoolIITSeatsConfig>({});
  const [pendingIITChanges, setPendingIITChanges] = useState<{ [className: string]: boolean }>({});
  const [isIITSyncing, setIsIITSyncing] = useState<{ [key: string]: boolean }>({});

  const [admissionsOpen, setAdmissionsOpen] = useState(true);
  const [isTogglingAdmissions, setIsTogglingAdmissions] = useState(false);

  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Subscribe to global admissions_open setting
  useEffect(() => {
    const unsubscribe = subscribeToAppSettings((settings) => {
      setAdmissionsOpen(settings.admissions_open ?? true);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to real-time seats configuration map
  useEffect(() => {
    const unsubscribe = subscribeToSeatsMap((config) => {
      setSeatsMap(config);
    });
    return () => unsubscribe();
  }, []);

  // Update localEdits when seatsMap changes, but preserve rows with pending changes
  useEffect(() => {
    setLocalEdits((prev) => {
      const merged = { ...prev };
      Object.entries(seatsMap).forEach(([className, config]) => {
        if (!pendingChanges[className]) {
          merged[className] = { ...config };
        }
      });
      return merged;
    });
  }, [seatsMap, pendingChanges]);

  // Poll real-time IIT seats configuration map
  useEffect(() => {
    let active = true;
    const pollIIT = async () => {
      try {
        const response = await fetch(getBackendUrl("/api/settings/iit-seats"), {
          cache: "no-store"
        });
        if (response.ok && active) {
          const data = await response.json();
          setIITSeatsMap(data);
        }
      } catch (e) {
        console.warn("Failed to fetch IIT seats:", e);
      }
    };
    pollIIT();
    const interval = setInterval(pollIIT, 3000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Update localIITEdits when iitSeatsMap changes, but preserve rows with pending changes
  useEffect(() => {
    setLocalIITEdits((prev) => {
      const merged = { ...prev };
      Object.entries(iitSeatsMap).forEach(([className, config]) => {
        if (!pendingIITChanges[className]) {
          merged[className] = { ...config };
        }
      });
      return merged;
    });
  }, [iitSeatsMap, pendingIITChanges]);

  const handleUpdateSeatCountLocal = (className: string, newCount: number) => {
    if (newCount < 0) return;
    
    setLocalEdits(prev => {
      const current = prev[className] || { availableSeats: 0, status: "House Full" };
      // Auto-update status if count changes
      let newStatus = current.status;
      if (newCount === 0) {
        newStatus = "House Full";
      } else if (newCount > 0 && newCount <= 5 && current.status === "House Full") {
        newStatus = "Seats Filling Fast";
      } else if (newCount > 5 && (current.status === "House Full" || current.status === "Seats Filling Fast")) {
        newStatus = "Admissions Open";
      }

      return {
        ...prev,
        [className]: { availableSeats: newCount, status: newStatus }
      };
    });
    
    setPendingChanges(prev => ({ ...prev, [className]: true }));
  };

  const handleUpdateStatusLocal = (className: string, newStatus: "Admissions Open" | "Seats Filling Fast" | "House Full") => {
    setLocalEdits(prev => {
      const current = prev[className] || { availableSeats: 0, status: "House Full" };
      return {
        ...prev,
        [className]: { ...current, status: newStatus }
      };
    });
    setPendingChanges(prev => ({ ...prev, [className]: true }));
  };

  const handleUpdateIITSeatCountLocal = (className: string, newTotal: number) => {
    if (newTotal < 0) return;
    
    setLocalIITEdits(prev => {
      const current = prev[className] || { total: 10, allocated: 0 };
      return {
        ...prev,
        [className]: { ...current, total: newTotal }
      };
    });
    
    setPendingIITChanges(prev => ({ ...prev, [className]: true }));
  };

  const handleUpdateIITStatusLocal = (className: string, targetStatus: "Admissions Open" | "Seats Filling Fast" | "House Full") => {
    setLocalIITEdits(prev => {
      const current = prev[className] || { total: 10, allocated: 0 };
      const allocated = current.allocated;
      let newTotal = current.total;

      if (targetStatus === "House Full") {
        newTotal = allocated;
      } else if (targetStatus === "Seats Filling Fast") {
        newTotal = allocated + 3;
      } else if (targetStatus === "Admissions Open") {
        newTotal = Math.max(allocated + 6, current.total);
        if (newTotal - allocated <= 5) {
          newTotal = allocated + 10;
        }
      }

      return {
        ...prev,
        [className]: { ...current, total: newTotal }
      };
    });
    setPendingIITChanges(prev => ({ ...prev, [className]: true }));
  };

  const handleApplyChanges = async (className: string) => {
    const config = localEdits[className];
    if (!config) return;

    setIsSyncing(prev => ({ ...prev, [className]: true }));
    setErrorMsg("");
    setSuccessMsg("");

    try {
      await updateClassSeats(className, config.availableSeats, config.status);
      setSuccessMsg(`Successfully applied and synced changes for ${className}!`);
      setPendingChanges(prev => ({ ...prev, [className]: false }));
    } catch (err: any) {
      console.error(`Failed to apply changes for ${className}:`, err);
      setErrorMsg(`Failed to save changes: ${err.message || "Unknown error"}`);
    } finally {
      setIsSyncing(prev => ({ ...prev, [className]: false }));
    }
  };

  const handleApplyIITChanges = async (className: string) => {
    const config = localIITEdits[className];
    if (!config) return;

    setIsIITSyncing(prev => ({ ...prev, [className]: true }));
    setErrorMsg("");
    setSuccessMsg("");

    try {
      await updateIITSeatsConfig(className, config.total, config.allocated);

      setSuccessMsg(`Successfully applied and synced IIT changes for ${className}!`);
      setPendingIITChanges(prev => ({ ...prev, [className]: false }));
    } catch (err: any) {
      console.error(`Failed to apply IIT changes for ${className}:`, err);
      setErrorMsg(`Failed to save IIT changes: ${err.message || "Unknown error"}`);
    } finally {
      setIsIITSyncing(prev => ({ ...prev, [className]: false }));
    }
  };

  const handleToggleAdmissions = async () => {
    const nextOpen = !admissionsOpen;
    setIsTogglingAdmissions(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const updated = await updateAdmissionsOpenStatus(nextOpen);
      setAdmissionsOpen(updated.admissions_open ?? nextOpen);
      setSuccessMsg(
        nextOpen
          ? "Admissions have been reopened for public applications."
          : "Admissions have been closed completely on the website."
      );
    } catch (err: any) {
      console.error("Failed to toggle admissions state:", err);
      setErrorMsg(`Failed to update admissions status: ${err.message || "Unknown error"}`);
    } finally {
      setIsTogglingAdmissions(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-6">
      {/* Title section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-left">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-white tracking-tight">Live Seat Availability Manager</h2>
            {isFirebaseConfigured ? (
              <span className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/30 px-2.5 py-0.5 rounded-full border border-emerald-900/30 font-medium">
                <Cloud className="w-3 h-3" /> Live Sync
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] text-amber-400 bg-amber-950/30 px-2.5 py-0.5 rounded-full border border-amber-900/30 font-medium">
                <CloudOff className="w-3 h-3" /> Sandbox
              </span>
            )}
          </div>
          <p className="text-slate-400 text-sm">
            Modify available seats and status. Click "Apply" to save updates and sync them automatically to the website.
          </p>
        </div>

        {/* One-tap Close / Reopen Admissions Control */}
        <div className="flex items-center gap-3 shrink-0">
          <span
            className={`text-[11px] font-bold px-3 py-1 rounded-full border uppercase tracking-wider ${
              admissionsOpen
                ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-400"
                : "bg-rose-950/40 border-rose-800/60 text-rose-400"
            }`}
          >
            {admissionsOpen ? "Open" : "Closed"}
          </span>
          <button
            type="button"
            onClick={handleToggleAdmissions}
            disabled={isTogglingAdmissions}
            className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-50 ${
              admissionsOpen
                ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-500/10"
                : "bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/10"
            }`}
          >
            {isTogglingAdmissions ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : admissionsOpen ? (
              <Lock className="w-4 h-4" />
            ) : (
              <Unlock className="w-4 h-4" />
            )}
            <span>{admissionsOpen ? "Close Admissions Completely" : "Reopen Admissions"}</span>
          </button>
        </div>
      </div>

      {/* Global alert notifications */}
      {(successMsg || errorMsg) && (
        <div
          className={`p-4 rounded-xl text-sm border flex items-start gap-2.5 text-left ${
            successMsg
              ? "bg-emerald-950/30 border-emerald-900/30 text-emerald-400"
              : "bg-rose-950/30 border-rose-900/30 text-rose-400"
          }`}
        >
          {successMsg ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div>
            <h5 className="font-semibold">{successMsg ? "Update Success" : "Sync Error"}</h5>
            <p className="text-xs mt-0.5 leading-relaxed">{successMsg || errorMsg}</p>
          </div>
        </div>
      )}

      {/* Main Row Editor Section */}
      <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-4 md:p-6 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 text-xs font-bold uppercase tracking-wider">
                <th className="py-3.5 px-4">Class Track</th>
                <th className="py-3.5 px-4 text-center">Available Seats</th>
                <th className="py-3.5 px-4">Admission Status Configuration</th>
                <th className="py-3.5 px-4 text-center">Sync Action</th>
                <th className="py-3.5 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {VALID_CLASSES.map((className) => {
                const config: ClassSeatConfig = localEdits[className] || { availableSeats: 0, status: "House Full" };
                const syncing = isSyncing[className] || false;
                const hasPending = pendingChanges[className] || false;

                return (
                  <tr key={className} className="hover:bg-slate-900/20 transition-colors">
                    {/* Class Label */}
                    <td className="py-4 px-4 font-semibold text-slate-100 text-sm">
                      <div className="flex items-center gap-2">
                        <Armchair className="w-4 h-4 text-amber-500 shrink-0" />
                        <span>{className}</span>
                      </div>
                    </td>

                    {/* Numeric Digital Tap Counter */}
                    <td className="py-4 px-4">
                      <div className="flex items-center justify-center gap-1.5 max-w-[160px] mx-auto">
                        <button
                          type="button"
                          onClick={() => handleUpdateSeatCountLocal(className, config.availableSeats - 1)}
                          disabled={config.availableSeats <= 0 || syncing}
                          className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-850 rounded-lg text-slate-300 disabled:opacity-30 disabled:hover:bg-slate-950 transition-colors shrink-0"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        
                        <input
                          type="number"
                          min="0"
                          value={config.availableSeats}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            handleUpdateSeatCountLocal(className, isNaN(val) ? 0 : val);
                          }}
                          disabled={syncing}
                          className="w-14 text-center bg-slate-950 border border-slate-850 rounded-lg py-1 text-sm font-semibold text-slate-100 outline-none focus:border-amber-500 transition-colors"
                        />

                        <button
                          type="button"
                          onClick={() => handleUpdateSeatCountLocal(className, config.availableSeats + 1)}
                          disabled={syncing}
                          className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-850 rounded-lg text-slate-300 disabled:opacity-30 transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>

                    {/* Status Pill Toggle Buttons */}
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateStatusLocal(className, "Admissions Open")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            config.status === "Admissions Open"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow shadow-emerald-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          Admissions Open
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUpdateStatusLocal(className, "Seats Filling Fast")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            config.status === "Seats Filling Fast"
                              ? "bg-amber-500/10 border-amber-500 text-amber-400 shadow shadow-amber-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          Seats Filling Fast
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUpdateStatusLocal(className, "House Full")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            config.status === "House Full"
                              ? "bg-rose-500/10 border-rose-500 text-rose-400 shadow shadow-rose-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          House Full
                        </button>
                      </div>
                    </td>

                    {/* Sync / Apply Action Button */}
                    <td className="py-4 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleApplyChanges(className)}
                        disabled={!hasPending || syncing}
                        className={`text-xs font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 mx-auto transition-all ${
                          hasPending
                            ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/10 cursor-pointer"
                            : "bg-slate-950 border border-slate-850 text-slate-550 cursor-not-allowed"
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
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Synced</span>
                          </>
                        )}
                      </button>
                    </td>

                    {/* Right-aligned Status Indicators */}
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className={`h-2 w-2 rounded-full ${
                          config.status === "Admissions Open" ? "bg-emerald-500 animate-pulse" :
                          config.status === "Seats Filling Fast" ? "bg-amber-500 animate-pulse" :
                          "bg-rose-500"
                        }`} />
                        <span className={`text-xs font-bold ${
                          config.status === "Admissions Open" ? "text-emerald-400" :
                          config.status === "Seats Filling Fast" ? "text-amber-400" :
                          "text-rose-450"
                        }`}>
                          {config.status}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* IIT Heading */}
      <div className="text-left mt-6 border-t border-slate-800 pt-6">
        <div className="flex items-center gap-2">
          <h2 className="text-2xl font-bold text-white tracking-tight">IIT</h2>
        </div>
        <p className="text-slate-400 text-sm">
          Modify seat capacity for the IIT Foundation tracks. Changes will be synced automatically.
        </p>
      </div>

      {/* IIT Seats Section */}
      <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-4 md:p-6 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 text-xs font-bold uppercase tracking-wider">
                <th className="py-3.5 px-4">Class Track</th>
                <th className="py-3.5 px-4 text-center">Available Seats</th>
                <th className="py-3.5 px-4">Admission Status Configuration</th>
                <th className="py-3.5 px-4 text-center">Sync Action</th>
                <th className="py-3.5 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {["Class 6", "Class 7", "Class 8", "Class 9"].map((className) => {
                const config = localIITEdits[className] || { total: 10, allocated: 0 };
                const syncing = isIITSyncing[className] || false;
                const hasPending = pendingIITChanges[className] || false;
                
                // Calculate dynamic status
                const allocated = config.allocated;
                const total = config.total;
                const currentStatus = total <= allocated ? "House Full" : (total - allocated <= 5) ? "Seats Filling Fast" : "Admissions Open";

                return (
                  <tr key={`${className}-iit`} className="hover:bg-slate-900/20 transition-colors">
                    {/* Class Label */}
                    <td className="py-4 px-4 font-semibold text-slate-100 text-sm">
                      <div className="flex items-center gap-2">
                        <Armchair className="w-4 h-4 text-amber-500 shrink-0" />
                        <div className="flex flex-col text-left">
                          <span>{className} IIT</span>
                          <span className="text-[10px] text-slate-400 font-normal">
                            Allocated: {allocated} seats
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Numeric Digital Tap Counter */}
                    <td className="py-4 px-4">
                      <div className="flex items-center justify-center gap-1.5 max-w-[160px] mx-auto">
                        <button
                          type="button"
                          onClick={() => handleUpdateIITSeatCountLocal(className, config.total - 1)}
                          disabled={config.total <= 0 || syncing}
                          className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-850 rounded-lg text-slate-300 disabled:opacity-30 disabled:hover:bg-slate-950 transition-colors shrink-0"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        
                        <input
                          type="number"
                          min="0"
                          value={config.total}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            handleUpdateIITSeatCountLocal(className, isNaN(val) ? 0 : val);
                          }}
                          disabled={syncing}
                          className="w-14 text-center bg-slate-950 border border-slate-850 rounded-lg py-1 text-sm font-semibold text-slate-100 outline-none focus:border-amber-500 transition-colors"
                        />

                        <button
                          type="button"
                          onClick={() => handleUpdateIITSeatCountLocal(className, config.total + 1)}
                          disabled={syncing}
                          className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-850 rounded-lg text-slate-300 disabled:opacity-30 transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>

                    {/* Status Pill Toggle Buttons */}
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateIITStatusLocal(className, "Admissions Open")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            currentStatus === "Admissions Open"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow shadow-emerald-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          Admissions Open
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUpdateIITStatusLocal(className, "Seats Filling Fast")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            currentStatus === "Seats Filling Fast"
                              ? "bg-amber-500/10 border-amber-500 text-amber-400 shadow shadow-amber-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          Seats Filling Fast
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUpdateIITStatusLocal(className, "House Full")}
                          disabled={syncing}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                            currentStatus === "House Full"
                              ? "bg-rose-500/10 border-rose-500 text-rose-400 shadow shadow-rose-500/10"
                              : "bg-slate-950 border-slate-850 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          House Full
                        </button>
                      </div>
                    </td>

                    {/* Sync / Apply Action Button */}
                    <td className="py-4 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleApplyIITChanges(className)}
                        disabled={!hasPending || syncing}
                        className={`text-xs font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 mx-auto transition-all ${
                          hasPending
                            ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/10 cursor-pointer"
                            : "bg-slate-950 border border-slate-850 text-slate-550 cursor-not-allowed"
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
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Synced</span>
                          </>
                        )}
                      </button>
                    </td>

                    {/* Right-aligned Status Indicators */}
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className={`h-2 w-2 rounded-full ${
                          currentStatus === "Admissions Open" ? "bg-emerald-500 animate-pulse" :
                          currentStatus === "Seats Filling Fast" ? "bg-amber-500 animate-pulse" :
                          "bg-rose-500"
                        }`} />
                        <span className={`text-xs font-bold ${
                          currentStatus === "Admissions Open" ? "text-emerald-400" :
                          currentStatus === "Seats Filling Fast" ? "text-amber-400" :
                          "text-rose-450"
                        }`}>
                          {currentStatus}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
