import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Save,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Unlock,
} from "lucide-react";
import {
  DEFAULT_ADMISSIONS_CLOSED_MESSAGE,
  getAdminAuthHeaders,
  getBackendUrl,
} from "@/lib/firebase";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { subscribeErpDataUpdated } from "@/lib/erpApi";
import { WebsiteSubShell } from "./WebsiteSubShell";

export default function WebsiteAppSettings() {
  const [admissionsOpen, setAdmissionsOpen] = useState(true);
  const [closedMessage, setClosedMessage] = useState(DEFAULT_ADMISSIONS_CLOSED_MESSAGE);
  const [approvePublicGalleryPosts, setApprovePublicGalleryPosts] = useState(true);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const endpoint = getBackendUrl("/api/admin/settings");

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      setIsLoading(true);
      try {
        const authHeaders = await getAdminAuthHeaders();
        const res = await fetch(endpoint, {
          method: "GET",
          headers: authHeaders,
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Failed to load settings (${res.status})`);
        }
        const data = await res.json();
        if (active) {
          setAdmissionsOpen(data.admissions_open ?? true);
          setClosedMessage(
            data.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
          );
          setApprovePublicGalleryPosts(data.approvePublicGalleryPosts ?? true);
          setFeedback({ type: null, text: "" });
        }
      } catch (err: any) {
        if (active) {
          setFeedback({
            type: "error",
            text: err.message || "Failed to load website settings.",
          });
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    loadSettings();
    const unsubscribeSync = subscribeErpDataUpdated(["seats", "settings"], () => {
      void loadSettings();
    });
    return () => {
      active = false;
      unsubscribeSync();
    };
  }, [endpoint]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback({ type: null, text: "" });
    try {
      const authHeaders = await getAdminAuthHeaders();
      const res = await fetch(endpoint, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({
          admissions_open: admissionsOpen,
          admissions_closed_message:
            closedMessage.trim() || DEFAULT_ADMISSIONS_CLOSED_MESSAGE,
          approvePublicGalleryPosts,
        }),
      });
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      const data = await res.json();
      setAdmissionsOpen(data.admissions_open ?? admissionsOpen);
      setClosedMessage(
        data.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
      );
      setApprovePublicGalleryPosts(
        data.approvePublicGalleryPosts ?? approvePublicGalleryPosts
      );
      setFeedback({
        type: "success",
        text: "App & Website settings saved and synced.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || "Failed to save website settings.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <WebsiteSubShell title="App & Website Settings" subtitle="Global Portal Controls">
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading website settings...</span>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setConfirmSaveOpen(true);
          }}
          className="space-y-4"
        >
          {/* Admissions Open / Closed Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    admissionsOpen
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {admissionsOpen ? (
                    <Unlock className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Online Admissions Portal
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {admissionsOpen
                      ? "Currently OPEN for new applications"
                      : "Currently CLOSED on the public website"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAdmissionsOpen((v) => !v)}
                className="shrink-0"
                aria-label="Toggle online admissions"
              >
                {admissionsOpen ? (
                  <ToggleRight className="w-11 h-11 text-emerald-600" />
                ) : (
                  <ToggleLeft className="w-11 h-11 text-slate-400" />
                )}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">
                Admissions Closed Banner Message
              </label>
              <textarea
                rows={3}
                value={closedMessage}
                onChange={(e) => setClosedMessage(e.target.value)}
                placeholder={DEFAULT_ADMISSIONS_CLOSED_MESSAGE}
                className="w-full p-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs text-slate-900 outline-none resize-y"
              />
            </div>
          </div>

          {/* Public Gallery Sharing Toggle */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FFF5EB] text-[#EA580C] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Public Gallery Memory Sharing
                </h3>
                <p className="text-[11px] text-slate-500">
                  Allow visitors to submit stories &amp; photos on the Gallery page
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setApprovePublicGalleryPosts((v) => !v)}
              className="shrink-0"
              aria-label="Toggle gallery sharing"
            >
              {approvePublicGalleryPosts ? (
                <ToggleRight className="w-11 h-11 text-[#244B3C]" />
              ) : (
                <ToggleLeft className="w-11 h-11 text-slate-400" />
              )}
            </button>
          </div>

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

          <button
            type="submit"
            disabled={isSaving}
            className="w-full py-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Settings...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Settings</span>
              </>
            )}
          </button>
        </form>
      )}

      <ErpConfirmModal
        isOpen={confirmSaveOpen}
        title="Save App & Website Settings?"
        description="This immediately updates live portal settings for the public website and mobile app."
        summary={`Admissions: ${admissionsOpen ? "Open" : "Closed"} • Public Gallery Auto-Post: ${approvePublicGalleryPosts ? "Direct/Pre-approved" : "Moderated"}`}
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="save"
        isBusy={isSaving}
        onCancel={() => {
          if (!isSaving) setConfirmSaveOpen(false);
        }}
        onConfirm={async () => {
          await handleSave({ preventDefault: () => {} } as React.FormEvent);
          setConfirmSaveOpen(false);
        }}
      />
    </WebsiteSubShell>
  );
}
