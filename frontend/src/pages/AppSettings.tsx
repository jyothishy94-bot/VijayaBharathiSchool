import React, { useState, useEffect } from "react";
import { Sparkles, Save, RefreshCw, CheckCircle, AlertTriangle, Cloud, CloudOff, ToggleLeft, ToggleRight } from "lucide-react";
import { isFirebaseConfigured, subscribeToAppSettings, updateAppSettings } from "@/lib/firebase";

export function AppSettings() {
  const [approvePublicGalleryPosts, setApprovePublicGalleryPosts] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });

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
      )}
    </div>
  );
}
