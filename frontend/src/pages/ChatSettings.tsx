import React, { useState, useEffect } from "react";
import { Sparkles, Key, FileJson, Save, RefreshCw, CheckCircle, AlertTriangle, Cloud, CloudOff, Eye, EyeOff } from "lucide-react";
import { isFirebaseConfigured, getBackendUrl, getAdminAuthHeaders, notifyAdminUnauthorized, ADMIN_UNLOCKED_EVENT } from "@/lib/firebase";

export function ChatSettings() {
  const [apiKey, setApiKey] = useState("");
  const [websiteData, setWebsiteData] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });

  const backendUrl = getBackendUrl("/api/admin/chat-config");

  // Fetch initial config on load
  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const response = await fetch(backendUrl, {
          method: "GET",
          headers: authHeaders
        });

        if (!response.ok) {
          if (response.status === 401) {
            notifyAdminUnauthorized();
          }
          throw new Error(`Server returned status: ${response.status}`);
        }

        const data = await response.json();
        setApiKey(data.api_key || "");
        setWebsiteData(data.website_data || "");
        setStatusMessage({ type: null, text: "" });
      } catch (err: any) {
        console.error("Failed to load chat config:", err);
        setStatusMessage({
          type: "error",
          text: `Failed to load settings from server: ${err.message || "Unknown network error"}`
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchConfig();
    window.addEventListener(ADMIN_UNLOCKED_EVENT, fetchConfig);
    return () => window.removeEventListener(ADMIN_UNLOCKED_EVENT, fetchConfig);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    setStatusMessage({ type: null, text: "" });

    try {
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(backendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({
          api_key: apiKey,
          website_data: websiteData
        })
      });

      if (!response.ok) {
        if (response.status === 401) {
          notifyAdminUnauthorized();
        }
        throw new Error(`Server returned status: ${response.status}`);
      }

      const data = await response.json();
      if (data.success) {
        setStatusMessage({
          type: "success",
          text: "Chatbot settings and website metrics updated successfully on the server."
        });
      } else {
        throw new Error(data.error || "Failed to update configuration.");
      }
    } catch (err: any) {
      console.error("Save config error:", err);
      setStatusMessage({
        type: "error",
        text: `Failed to save settings: ${err.message || "Unknown server error"}`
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
          <h2 className="text-2xl font-bold text-white tracking-tight text-left">Chatbot Console & settings</h2>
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
          Configure backend API Gateways and the text information source for the school chatbot guide.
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
            
            {/* Setting 1: API Token Gateway */}
            <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
                <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
                  <Key className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <h3 className="font-semibold text-slate-200 text-sm">API Token Gateway</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Gemini API credentials for NLP reasoning queries.</p>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="apiKeyInput" className="text-xs text-slate-400 font-medium text-left">
                  Gemini API Access Token
                </label>
                <div className="relative">
                  <input
                    id="apiKeyInput"
                    type={showKey ? "text" : "password"}
                    placeholder="Enter Gemini API key here..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="w-full pl-4 pr-12 py-3 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 font-mono outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-450 hover:text-slate-200 transition-colors"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </section>

            {/* Setting 2: Information Feeding Hub */}
            <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
                    <FileJson className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-semibold text-slate-200 text-sm">Information Feeding Hub</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Define knowledge parameters dynamically in website_data.json.</p>
                  </div>
                </div>
                <span className="text-[10px] text-slate-400 bg-slate-950 px-2.5 py-1 rounded border border-slate-900 font-mono">
                  data/website_data.json
                </span>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="websiteDataInput" className="text-xs text-slate-400 font-medium text-left">
                  School Metrics & Guidelines Text Content
                </label>
                <textarea
                  id="websiteDataInput"
                  rows={14}
                  placeholder="Paste or type website content context (term dates, guidelines, contact phone numbers) to instruct the AI guide..."
                  value={websiteData}
                  onChange={(e) => setWebsiteData(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-xs text-slate-100 font-mono leading-relaxed outline-none transition-all resize-y"
                />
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
