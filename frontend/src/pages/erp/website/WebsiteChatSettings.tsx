import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileJson,
  Key,
  Loader2,
  Save,
} from "lucide-react";
import { getAdminAuthHeaders, getBackendUrl } from "@/lib/firebase";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { WebsiteSubShell } from "./WebsiteSubShell";

export default function WebsiteChatSettings() {
  const [apiKey, setApiKey] = useState("");
  const [websiteData, setWebsiteData] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const endpoint = getBackendUrl("/api/admin/chat-config");

  useEffect(() => {
    let active = true;
    const loadConfig = async () => {
      setIsLoading(true);
      try {
        const authHeaders = await getAdminAuthHeaders();
        const res = await fetch(endpoint, {
          method: "GET",
          headers: authHeaders,
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Failed to load chat config (${res.status})`);
        }
        const data = await res.json();
        if (active) {
          setApiKey(data.api_key || "");
          setWebsiteData(data.website_data || "");
          setFeedback({ type: null, text: "" });
        }
      } catch (err: any) {
        if (active) {
          setFeedback({
            type: "error",
            text: err.message || "Failed to load chatbot configuration.",
          });
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    loadConfig();
    return () => {
      active = false;
    };
  }, [endpoint]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback({ type: null, text: "" });
    try {
      const authHeaders = await getAdminAuthHeaders();
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({
          api_key: apiKey,
          website_data: websiteData,
        }),
      });
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to update chat settings.");
      }
      setFeedback({
        type: "success",
        text: "VBHS AI Guide settings updated on the server.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || "Failed to save chatbot settings.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <WebsiteSubShell title="Chat Settings" subtitle="VBHS AI Guide">
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading chatbot settings...</span>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setConfirmSaveOpen(true);
          }}
          className="space-y-4"
        >
          {/* API Key Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#E8E5EC] text-[#6D28D9] flex items-center justify-center">
                <Key className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900">Gemini API Key</h3>
                <p className="text-[11px] text-slate-500">
                  Access token for the VBHS AI Guide chatbot
                </p>
              </div>
            </div>

            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Enter Gemini API key..."
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs font-mono text-slate-900 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Toggle API key visibility"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Website Data Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E6EBD8] text-[#244B3C] flex items-center justify-center">
                  <FileJson className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    School Knowledge Data
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Facts &amp; guidelines fed to the AI guide
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                website_data.json
              </span>
            </div>

            <textarea
              rows={12}
              value={websiteData}
              onChange={(e) => setWebsiteData(e.target.value)}
              placeholder="Paste or edit website school metrics, timings, and FAQ information..."
              className="w-full p-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs font-mono text-slate-900 leading-relaxed outline-none resize-y"
            />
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
                <span>Saving Configuration...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Chat Settings</span>
              </>
            )}
          </button>
        </form>
      )}

      <ErpConfirmModal
        isOpen={confirmSaveOpen}
        title="Save Chat Settings?"
        description="This updates the VBHS AI Guide chatbot configuration and school FAQ knowledge on the server."
        summary={apiKey ? "API key & website knowledge base will be synced" : "Website knowledge base will be synced"}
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
