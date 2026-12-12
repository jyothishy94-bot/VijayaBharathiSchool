import React, { useState, useEffect } from "react";
import { Sparkles, Save, RefreshCw, CheckCircle, AlertTriangle, Cloud, CloudOff, ToggleLeft, ToggleRight, KeyRound, Eye, EyeOff, Trash2 } from "lucide-react";
import {
  isFirebaseConfigured,
  subscribeToAppSettings,
  updateAppSettings,
  getStoredAdminPassword,
  verifyAdminPassword,
  clearAdminPassword,
  ADMIN_UNLOCKED_EVENT
} from "@/lib/firebase";

export function AppSettings() {
  const [approvePublicGalleryPosts, setApprovePublicGalleryPosts] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });

  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [hasSavedPassword, setHasSavedPassword] = useState(() => Boolean(getStoredAdminPassword()));
  const [isVerifyingPassword, setIsVerifyingPassword] = useState(false);
  const [authStatusMessage, setAuthStatusMessage] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });

  useEffect(() => {
    const syncSavedState = () => {
      setHasSavedPassword(Boolean(getStoredAdminPassword()));
    };
    window.addEventListener(ADMIN_UNLOCKED_EVENT, syncSavedState);
    return () => window.removeEventListener(ADMIN_UNLOCKED_EVENT, syncSavedState);
  }, []);

  const handleVerifyAndSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPasswordInput.trim()) {
      setAuthStatusMessage({ type: "error", text: "Please enter the admin access password." });
      return;
    }

    setIsVerifyingPassword(true);
    setAuthStatusMessage({ type: null, text: "" });

    try {
      const ok = await verifyAdminPassword(adminPasswordInput);
      if (ok) {
        setHasSavedPassword(true);
        setAdminPasswordInput("");
        setAuthStatusMessage({
          type: "success",
          text: "Admin password verified and saved for backend sync."
        });
      } else {
        setAuthStatusMessage({
          type: "error",
          text: "Unauthorized: incorrect admin password."
        });
      }
    } catch (err: any) {
      setAuthStatusMessage({
        type: "error",
        text: `Verification failed: ${err.message || "Network error"}`
      });
    } finally {
      setIsVerifyingPassword(false);
    }
  };

  const handleClearPassword = () => {
    clearAdminPassword();
    setHasSavedPassword(false);
    setAdminPasswordInput("");
    setAuthStatusMessage({
      type: "success",
      text: "Saved admin password cleared from this device."
    });
  };

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeToAppSettings((settings) => {
      if (active) {
        setApprovePublicGalleryPosts(settings.approvePublicGalleryPosts);
        setIsLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    setStatusMessage({ type: null, text: "" });

    try {
      await updateAppSettings({
        approvePublicGalleryPosts
      });
      setStatusMessage({
        type: "success",
        text: "Global application configurations updated successfully."
      });
    } catch (err: any) {
      console.error("Save config error:", err);
      setStatusMessage({
        type: "error",
        text: `Failed to save settings: ${err.message || "Unknown error"}`
      });
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto flex flex-col gap-6">
      {/* Title */}
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-2xl font-bold text-white tracking-tight text-left">App Configurations & Control</h2>
          {isFirebaseConfigured ? (
            <span className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/30 px-2.5 py-0.5 rounded-full border border-emerald-900/30 font-medium">
              <Cloud className="w-3 h-3" /> Live Auth
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[10px] text-amber-400 bg-amber-950/30 px-2.5 py-0.5 rounded-full border border-amber-900/30 font-medium">
              <CloudOff className="w-3 h-3" /> Sandbox Mode
            </span>
          )}
        </div>
        <p className="text-slate-400 text-sm text-left">
          Manage interactive features, public website sharing permissions, and application behaviors.
        </p>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
          <RefreshCw className="w-8 h-8 animate-spin text-amber-500" />
          <span className="text-sm font-medium">Loading settings from backend...</span>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Compact Admin Access Password Card */}
          <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <h3 className="font-semibold text-slate-200 text-sm">Admin Access Password</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Verify once to authorize seat updates and admin actions on this device.</p>
                </div>
              </div>
              <span
                className={`text-[10px] px-2.5 py-0.5 rounded-full border font-medium ${
                  hasSavedPassword
                    ? "text-emerald-400 bg-emerald-950/30 border-emerald-900/30"
                    : "text-amber-400 bg-amber-950/30 border-amber-900/30"
                }`}
              >
                {hasSavedPassword ? "Unlocked" : "Locked"}
              </span>
            </div>

            <form onSubmit={handleVerifyAndSavePassword} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <input
                  type={showAdminPassword ? "text" : "password"}
                  placeholder={hasSavedPassword ? "Enter new password to replace saved key..." : "Enter admin access password..."}
                  value={adminPasswordInput}
                  onChange={(e) => setAdminPasswordInput(e.target.value)}
                  className="w-full pl-3.5 pr-10 py-2.5 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={isVerifyingPassword}
                className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shrink-0"
              >
                {isVerifyingPassword ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{isVerifyingPassword ? "Verifying..." : "Verify & Save"}</span>
              </button>
              {hasSavedPassword && (
                <button
                  type="button"
                  onClick={handleClearPassword}
                  className="px-3 py-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </form>

            {authStatusMessage.text && (
              <p
                className={`text-xs text-left ${
                  authStatusMessage.type === "success" ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {authStatusMessage.text}
              </p>
            )}
          </section>

          <form onSubmit={handleSave} className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-6">
            
            {/* Gallery posts permission switch */}
            <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-semibold text-slate-200 text-sm">Approve Public Gallery Posts</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Control whether website visitors can share their school memories.</p>
                  </div>
                </div>
                
                {/* Switch button */}
                <button
                  type="button"
                  onClick={() => setApprovePublicGalleryPosts(!approvePublicGalleryPosts)}
                  className="focus:outline-none transition-all duration-200 p-1 rounded-lg hover:bg-slate-800"
                >
                  {approvePublicGalleryPosts ? (
                    <ToggleRight className="w-12 h-12 text-amber-500 animate-pulse" />
                  ) : (
                    <ToggleLeft className="w-12 h-12 text-slate-500" />
                  )}
                </button>
              </div>

              <div className="text-left">
                <p className="text-xs text-slate-400 leading-relaxed">
                  When this toggle is <strong>ON</strong>, visitors to the public Gallery webpage will see a "Share Your Memory" action button, allowing them to submit stories and images. 
                  If turned <strong>OFF</strong>, the sharing button will instantly disappear/disable on the website, preventing any submissions.
                </p>
              </div>
            </section>

          </div>

          {/* Status Message */}
          {statusMessage.text && (
            <div
              className={`p-4 rounded-xl text-sm border flex items-start gap-2.5 text-left ${
                statusMessage.type === "success"
                  ? "bg-emerald-950/30 border-emerald-900/30 text-emerald-400"
                  : "bg-rose-950/30 border-rose-900/30 text-rose-400"
              }`}
            >
              {statusMessage.type === "success" ? (
                <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              )}
              <div>
                <h5 className="font-semibold">
                  {statusMessage.type === "success" ? "Config Update Success" : "Sync Error / Authorization Failure"}
                </h5>
                <p className="text-xs mt-0.5 leading-relaxed">{statusMessage.text}</p>
              </div>
            </div>
          )}

          {/* Action Trigger */}
          <button
            type="submit"
            disabled={isUpdating}
            className={`w-full py-3.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-lg shadow-amber-500/10 flex items-center justify-center gap-2 transition-all duration-200 ${
              isUpdating ? "opacity-50 cursor-not-allowed" : "hover:-translate-y-0.5 active:translate-y-0"
            }`}
          >
            {isUpdating ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>Committing config to backend...</span>
              </>
            ) : (
              <>
                <Save className="w-5 h-5" />
                <span>Save Configurations</span>
              </>
            )}
          </button>
        </form>
        </div>
      )}
    </div>
  );
}
