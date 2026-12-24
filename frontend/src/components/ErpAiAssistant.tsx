import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileText,
  HelpCircle,
  Loader2,
  Lock,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  ErpAiActionPreviewResponse,
  ErpAiAnswerResponse,
  ErpAiClarifyResponse,
  ErpAiHistoryItem,
  ErpAiWhatsappAlert,
  ErpApiError,
  ErpUser,
  confirmErpAiAction,
  dispatchErpDataUpdated,
  sendErpAiMessage,
} from "@/lib/erpApi";
import { saveFileToDevice, textToBase64 } from "@/lib/nativeDownload";
import { downloadAiReportPdf } from "@/lib/pdfGenerator";
import { useToast } from "@/hooks/use-toast";

interface ErpAiAssistantProps {
  user: ErpUser;
}

type ActionCardStatus = "pending" | "confirming" | "confirmed" | "cancelled";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  kind?: "answer" | "clarify" | "action_preview" | "forbidden" | "error";
  answer?: ErpAiAnswerResponse;
  clarify?: ErpAiClarifyResponse;
  preview?: ErpAiActionPreviewResponse;
  actionStatus?: ActionCardStatus;
  confirmedMessage?: string;
  whatsappAlerts?: ErpAiWhatsappAlert[];
  actionError?: string;
}

const PRINCIPAL_STARTERS = [
  "Today's attendance",
  "List all notices",
  "Class-wise pending fees",
  "Post a holiday notice",
  "Close admissions",
];

const TEACHER_STARTERS = [
  "Mark my section present today",
  "Students below 75% in my class",
];

function csvEscapeCell(raw: unknown): string {
  const s = String(raw ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildStarterWelcome(user: ErpUser): ChatEntry {
  const isPrincipal = user.role === "principal";
  const scopeText = isPrincipal
    ? "school-wide attendance, marks, fees, students, notices, seats, and admissions"
    : `${user.assignedGrade || "your assigned class"}${
        user.assignedSection ? ` - Section ${user.assignedSection}` : ""
      } attendance, marks, and class roster`;

  return {
    id: "welcome",
    role: "assistant",
    kind: "answer",
    text: `Hello ${user.name || (isPrincipal ? "Principal" : "Teacher")}! Ask questions or give commands in English, Telugu, or Tenglish for ${scopeText}.`,
    answer: {
      type: "answer",
      reply: "",
      highlights: [],
      columns: [],
      rows: [],
      suggested_followups: isPrincipal ? PRINCIPAL_STARTERS : TEACHER_STARTERS,
    },
  };
}

function storageKeyForUser(user: ErpUser): string {
  return `vbhs_erp_ai_chat::${(user.username || "staff").toLowerCase()}::${user.role}`;
}

export function ErpAiAssistant({ user }: ErpAiAssistantProps) {
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>(() => {
    try {
      if (typeof sessionStorage !== "undefined") {
        const saved = sessionStorage.getItem(storageKeyForUser(user));
        if (saved) {
          const parsed = JSON.parse(saved) as ChatEntry[];
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch {
      // Ignore storage parse error
    }
    return [buildStarterWelcome(user)];
  });
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lockedActionIdsRef = useRef<Set<string>>(new Set());

  const isAllowed = user.role === "principal" || user.role === "teacher";
  const isPrincipal = user.role === "principal";
  const roleBadgeLabel = isPrincipal ? "Principal Copilot" : "Teacher Assistant";
  const teacherScopeLabel =
    !isPrincipal && user.assignedGrade
      ? `${user.assignedGrade === "ALL" ? "All Classes" : user.assignedGrade} • ${
          user.assignedSection === "ALL"
            ? "All Sections"
            : `Sec ${user.assignedSection || "A"}`
        }`
      : "";

  useEffect(() => {
    if (!isAllowed) return;
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(
          storageKeyForUser(user),
          JSON.stringify(messages.slice(-30))
        );
      }
    } catch {
      // Ignore sessionStorage quota issues
    }
  }, [messages, user, isAllowed]);

  useEffect(() => {
    if (isAllowed && isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen, isSending, isAllowed]);

  useEffect(() => {
    if (!isAllowed || !isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isOpen, isAllowed]);

  if (!isAllowed) {
    return null;
  }

  const handleClearChat = () => {
    const fresh = [buildStarterWelcome(user)];
    setMessages(fresh);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(storageKeyForUser(user));
      }
    } catch {
      // Ignore storage error
    }
  };

  const buildHistoryPayload = (entries: ChatEntry[]): ErpAiHistoryItem[] => {
    return entries
      .filter((m) => m.id !== "welcome" && m.text.trim().length > 0)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.clarify?.options?.length ? { options: m.clarify.options } : {}),
      }));
  };

  const submitPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || isSending) return;

    const userMsg: ChatEntry = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: clean,
    };

    const historySnapshot = buildHistoryPayload(messages);
    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsSending(true);

    try {
      const res = await sendErpAiMessage(clean, historySnapshot);
      if (res.type === "action_preview") {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            kind: "action_preview",
            text: res.reply,
            preview: res,
            actionStatus: "pending",
            whatsappAlerts: res.whatsapp_alerts,
          },
        ]);
      } else if (res.type === "clarify") {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            kind: "clarify",
            text: res.reply,
            clarify: res,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            kind: "answer",
            text: res.reply,
            answer: res,
          },
        ]);
      }
    } catch (err) {
      const isForbidden = err instanceof ErpApiError && err.status === 403;
      const errMsg =
        err instanceof Error ? err.message : "Could not process your request.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          kind: isForbidden ? "forbidden" : "error",
          text: errMsg,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmAction = async (entryId: string) => {
    const target = messages.find((m) => m.id === entryId);
    if (
      !target?.preview ||
      target.actionStatus !== "pending" ||
      lockedActionIdsRef.current.has(entryId)
    ) {
      return;
    }
    lockedActionIdsRef.current.add(entryId);

    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId
          ? { ...m, actionStatus: "confirming", actionError: undefined }
          : m
      )
    );

    try {
      const res = await confirmErpAiAction({
        action_id: target.preview.action_id,
        action_type: target.preview.action_type,
        payload: target.preview.payload,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? {
                ...m,
                actionStatus: "confirmed",
                confirmedMessage: res.message,
                whatsappAlerts: res.whatsapp_alerts || m.whatsappAlerts,
              }
            : m
        )
      );

      if (Array.isArray(res.refresh_targets) && res.refresh_targets.length > 0) {
        dispatchErpDataUpdated(res.refresh_targets);
      }

      toast({
        title: "Applied Successfully",
        description: res.message,
      });
    } catch (err) {
      lockedActionIdsRef.current.delete(entryId);
      const errMsg =
        err instanceof Error ? err.message : "Failed to apply update.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? { ...m, actionStatus: "pending", actionError: errMsg }
            : m
        )
      );
      toast({
        title: "Update Failed",
        description: errMsg,
        variant: "destructive",
      });
    }
  };

  const handleCancelAction = (entryId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId ? { ...m, actionStatus: "cancelled" } : m
      )
    );
  };

  const handleExportCsv = async (entry: ChatEntry) => {
    const ans = entry.answer;
    if (!ans) return;
    setExportingId(`${entry.id}_csv`);
    try {
      const lines: string[] = [];
      if (ans.columns.length > 0 && ans.rows.length > 0) {
        lines.push(ans.columns.map(csvEscapeCell).join(","));
        ans.rows.forEach((row) => {
          lines.push(row.map(csvEscapeCell).join(","));
        });
      } else if (ans.highlights.length > 0) {
        lines.push("Metric,Value");
        ans.highlights.forEach((h) => {
          lines.push(`${csvEscapeCell(h.label)},${csvEscapeCell(h.value)}`);
        });
      }
      const csvText = "\uFEFF" + lines.join("\r\n") + "\r\n";
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await saveFileToDevice({
        base64Data: textToBase64(csvText),
        fileName: `VBHS_AI_Export_${stamp}.csv`,
        mimeType: "text/csv",
      });
      toast({
        title: "CSV Exported",
        description:
          res.method === "android"
            ? `Saved ${res.fileName} to Downloads.`
            : `Downloaded ${res.fileName}.`,
      });
    } catch (err) {
      toast({
        title: "CSV Export Failed",
        description: err instanceof Error ? err.message : "Could not export CSV.",
        variant: "destructive",
      });
    } finally {
      setExportingId(null);
    }
  };

  const handleExportPdf = async (entry: ChatEntry) => {
    const ans = entry.answer;
    if (!ans) return;
    setExportingId(`${entry.id}_pdf`);
    try {
      const res = await downloadAiReportPdf({
        title: isPrincipal ? "Principal Copilot Report" : "Class Teacher Report",
        subtitle: roleBadgeLabel.toUpperCase(),
        summaryText: entry.text,
        highlights: ans.highlights,
        columns: ans.columns,
        rows: ans.rows,
        generatedBy: user.name || roleBadgeLabel,
      });
      toast({
        title: "PDF Ready",
        description: `Downloaded ${res.filename}.`,
      });
    } catch (err) {
      toast({
        title: "PDF Export Failed",
        description: err instanceof Error ? err.message : "Could not generate PDF.",
        variant: "destructive",
      });
    } finally {
      setExportingId(null);
    }
  };

  const openWhatsAppAlert = (alert: ErpAiWhatsappAlert) => {
    if (!alert.waUrl) return;
    const opened = window.open(alert.waUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = alert.waUrl;
    }
  };

  return (
    <>
      {/* Floating Corner AI Button inside logged-in ERP shell */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open ERP AI Assistant"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
          className="fixed bottom-5 right-5 z-50 h-12 px-4 rounded-full bg-[#244B3C] hover:bg-[#1b3a2e] text-white border-2 border-[#FDF6EC] shadow-xl flex items-center gap-2 hover:scale-105 active:scale-95 transition-all duration-200"
        >
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-xs font-bold tracking-wide">AI Copilot</span>
        </button>
      )}

      {/* Full-Screen (Mobile) / Sleek Side-Drawer (Desktop) Light-Themed AI Chatbot */}
      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="ERP AI Assistant"
            className="fixed inset-0 z-[95] flex justify-end bg-slate-900/25 backdrop-blur-[1px] animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-full md:w-[440px] lg:w-[480px] bg-[#F7F8FA] text-slate-900 md:border-l md:border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200"
            >
              {/* Clean Light Header */}
              <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#FDF6EC] border border-amber-200 text-[#244B3C] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h2 className="font-serif font-bold text-sm text-slate-900 truncate">
                        VBHS AI Assistant
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isPrincipal
                            ? "bg-[#FDF6EC] border-amber-300 text-[#244B3C]"
                            : "bg-[#E3F2FD] border-sky-200 text-[#0284C7]"
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {roleBadgeLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {isPrincipal
                        ? "English, Telugu & Tenglish • Full ERP Access"
                        : `Scoped: ${teacherScopeLabel || "Assigned Class"}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearChat}
                    title="Clear Chat"
                    aria-label="Clear Chat"
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Close AI Assistant"
                    className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Quick Starter Chips Strip */}
              <div className="bg-[#FDF6EC]/80 border-b border-amber-200/70 px-3.5 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {(isPrincipal ? PRINCIPAL_STARTERS : TEACHER_STARTERS).map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isSending}
                    onClick={() => submitPrompt(chip)}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-semibold whitespace-nowrap shrink-0 shadow-2xs disabled:opacity-50 transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Chat Messages Area */}
              <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3.5">
                {messages.map((entry) => {
                  if (entry.role === "user") {
                    return (
                      <div key={entry.id} className="flex justify-end">
                        <div className="max-w-[85%] bg-[#244B3C] text-white rounded-2xl rounded-br-sm px-3.5 py-2.5 text-xs leading-relaxed shadow-sm whitespace-pre-wrap">
                          {entry.text}
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "forbidden" || entry.kind === "error") {
                    const isForbidden = entry.kind === "forbidden";
                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div
                          className={`max-w-[92%] rounded-2xl rounded-bl-sm p-3.5 text-xs leading-relaxed border shadow-sm flex items-start gap-2.5 ${
                            isForbidden
                              ? "bg-amber-50 border-amber-300 text-amber-950"
                              : "bg-rose-50 border-rose-200 text-rose-800"
                          }`}
                        >
                          {isForbidden ? (
                            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className="font-bold mb-0.5">
                              {isForbidden ? "Permission Restricted" : "Assistant Notice"}
                            </p>
                            <p className="whitespace-pre-wrap">{entry.text}</p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "clarify") {
                    const clar = entry.clarify;
                    const clarColumns = clar?.columns || [];
                    const clarRows = clar?.rows || [];
                    const clarChips =
                      (clar?.options && clar.options.length > 0
                        ? clar.options
                        : clar?.suggested_followups) || [];

                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div className="w-full max-w-[95%] bg-white border border-sky-200 rounded-2xl rounded-bl-sm p-3.5 shadow-sm space-y-2.5 text-xs">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-extrabold uppercase tracking-wider">
                            <HelpCircle className="w-3 h-3" />
                            <span>Clarification Needed</span>
                          </div>
                          <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                            {entry.text}
                          </p>

                          {clarColumns.length > 0 && clarRows.length > 0 && (
                            <div className="border border-slate-200 rounded-xl overflow-x-auto">
                              <table className="w-full text-[11px] text-left">
                                <thead className="bg-[#244B3C] text-white text-[10px] uppercase">
                                  <tr>
                                    {clarColumns.map((col, idx) => (
                                      <th key={idx} className="py-1.5 px-2.5 whitespace-nowrap font-bold">
                                        {col}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {clarRows.map((row, rIdx) => (
                                    <tr key={rIdx} className={rIdx % 2 === 0 ? "bg-white" : "bg-slate-50/70"}>
                                      {row.map((cell, cIdx) => (
                                        <td key={cIdx} className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {clarChips.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                              {clarChips.map((chip, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => submitPrompt(chip)}
                                  className="px-2.5 py-1 rounded-full bg-[#FDF6EC] hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  {chip}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "action_preview" && entry.preview) {
                    const prev = entry.preview;
                    const status = entry.actionStatus || "pending";
                    const isConfirmed = status === "confirmed";
                    const isCancelled = status === "cancelled";
                    const isConfirming = status === "confirming";
                    const affectedCount = prev.affectedItems?.length || 0;
                    const isLargeBulk = affectedCount > 10;
                    const isClearOrReset =
                      prev.action_type.includes("delete") ||
                      prev.action_type.includes("clear") ||
                      prev.payload?.feeMode === "clear" ||
                      prev.payload?.deleteReceipt === true;
                    const isDestructive = Boolean(
                      prev.isDestructive ||
                        isClearOrReset ||
                        isLargeBulk
                    );
                    const scopeBadgeText =
                      prev.scopeBadge ||
                      (affectedCount > 1
                        ? `BULK • ${affectedCount} records`
                        : "SINGLE • 1 record");
                    const alertsWithPhone = (entry.whatsappAlerts || []).filter(
                      (a) => a.hasPhone
                    );

                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div
                          className={`w-full max-w-[95%] rounded-2xl rounded-bl-sm border shadow-sm overflow-hidden ${
                            isConfirmed
                              ? "bg-emerald-50 border-emerald-300"
                              : isCancelled
                                ? "bg-slate-50 border-slate-200 opacity-80"
                                : isDestructive
                                  ? "bg-white border-rose-300"
                                  : "bg-white border-amber-300"
                          }`}
                        >
                          {/* Preview Card Header */}
                          <div
                            className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 flex-wrap ${
                              isConfirmed
                                ? "bg-emerald-100/70 border-emerald-200 text-emerald-900"
                                : isCancelled
                                  ? "bg-slate-100 border-slate-200 text-slate-600"
                                  : isDestructive
                                    ? "bg-rose-50 border-rose-200 text-rose-900"
                                    : "bg-[#FDF6EC] border-amber-200 text-[#244B3C]"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isConfirmed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              ) : isDestructive ? (
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                              ) : (
                                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                              )}
                              <span className="text-[11px] font-extrabold uppercase tracking-wider truncate">
                                {isConfirmed
                                  ? "Confirmed & Applied"
                                  : isCancelled
                                    ? "Action Cancelled"
                                    : isClearOrReset
                                      ? "Destructive Action • Confirm"
                                      : isLargeBulk
                                        ? "Large Bulk Update • Confirm"
                                        : "Confirmation Required"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold tracking-wide ${
                                  affectedCount > 1
                                    ? "bg-amber-100/90 border-amber-300 text-amber-950"
                                    : "bg-white/90 border-slate-200 text-slate-700"
                                }`}
                              >
                                {scopeBadgeText}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-white/90 border border-slate-200 text-[10px] font-mono font-bold text-slate-700">
                                {prev.action_type}
                              </span>
                            </div>
                          </div>

                          <div className="p-3.5 space-y-2.5 text-xs">
                            {isDestructive && !isConfirmed && !isCancelled && (
                              <div className="px-2.5 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-semibold flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>
                                  {isClearOrReset
                                    ? "Destructive delete / reset warning — please review the affected records before applying."
                                    : `Large bulk update warning — ${affectedCount} records will be modified at once.`}
                                </span>
                              </div>
                            )}

                            <p className="font-semibold text-slate-900 leading-relaxed">
                              {isConfirmed && entry.confirmedMessage
                                ? entry.confirmedMessage
                                : prev.summary || entry.text}
                            </p>

                            {prev.affectedItems && prev.affectedItems.length > 0 && !isConfirmed && (
                              <div
                                className={`px-2.5 py-2 rounded-xl border text-[11px] space-y-0.5 ${
                                  isClearOrReset
                                    ? "bg-rose-50/70 border-rose-200 text-rose-950"
                                    : "bg-[#FDF6EC]/80 border-amber-200 text-slate-800"
                                }`}
                              >
                                <p
                                  className={`font-bold text-[10px] uppercase tracking-wider ${
                                    isClearOrReset ? "text-rose-700" : "text-amber-800"
                                  }`}
                                >
                                  Sample Affected Items ({prev.affectedItems.length})
                                </p>
                                <ul className="list-disc pl-4 space-y-0.5">
                                  {prev.affectedItems.slice(0, 8).map((item, idx) => (
                                    <li key={idx} className="break-words">{item}</li>
                                  ))}
                                  {prev.affectedItems.length > 8 && (
                                    <li
                                      className={`italic font-semibold ${
                                        isClearOrReset ? "text-rose-700" : "text-[#244B3C]"
                                      }`}
                                    >
                                      + {prev.affectedItems.length - 8} more...
                                    </li>
                                  )}
                                </ul>
                              </div>
                            )}

                            {/* Changes Table */}
                            {prev.changes && prev.changes.length > 0 && (
                              <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
                                <table className="w-full text-[11px] text-left">
                                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                                    <tr>
                                      <th className="py-1.5 px-2.5">Field</th>
                                      <th className="py-1.5 px-2.5">Before</th>
                                      <th className="py-1.5 px-2.5">After</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {prev.changes.map((chg, idx) => (
                                      <tr key={idx}>
                                        <td className="py-1.5 px-2.5 font-semibold text-slate-800 whitespace-nowrap">
                                          {chg.field}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-slate-500">
                                          {chg.before}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2.5 font-bold ${
                                            isDestructive ? "text-rose-700" : "text-[#244B3C]"
                                          }`}
                                        >
                                          {chg.after}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {entry.actionError && (
                              <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-start gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{entry.actionError}</span>
                              </div>
                            )}

                            {/* Green Confirmation Badge & Optional 1-Tap WhatsApp Alert Buttons */}
                            {isConfirmed && (
                              <div className="space-y-2">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Live ERP &amp; Database Synced</span>
                                </div>

                                {alertsWithPhone.length > 0 && (
                                  <div className="pt-1 space-y-1.5">
                                    <p className="text-[11px] font-bold text-slate-700">
                                      Send Absent Alert on WhatsApp:
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      {alertsWithPhone.map((al) => (
                                        <button
                                          key={al.admissionNo}
                                          type="button"
                                          onClick={() => openWhatsAppAlert(al)}
                                          className="px-2.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-xs"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" />
                                          <span>{al.studentName}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Confirm / Cancel Buttons */}
                            {(status === "pending" || isConfirming) && (
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleCancelAction(entry.id)}
                                  className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleConfirmAction(entry.id)}
                                  className={`flex-1 py-2 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 ${
                                    isDestructive
                                      ? "bg-rose-600 hover:bg-rose-700"
                                      : "bg-[#244B3C] hover:opacity-95"
                                  }`}
                                >
                                  {isConfirming ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Applying...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Confirm &amp; Apply</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // Standard Data Answer Bubble
                  const ans = entry.answer;
                  const hasTable =
                    Boolean(ans?.columns?.length) && Boolean(ans?.rows?.length);
                  const hasHighlights = Boolean(ans?.highlights?.length);
                  const canExport = hasTable || hasHighlights;

                  return (
                    <div key={entry.id} className="flex justify-start">
                      <div className="w-full max-w-[95%] bg-white border border-slate-200 rounded-2xl rounded-bl-sm p-3.5 shadow-sm space-y-3 text-xs">
                        <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                          {entry.text}
                        </p>

                        {/* KPI Highlight Pills */}
                        {hasHighlights && (
                          <div className="flex flex-wrap gap-1.5">
                            {ans!.highlights.map((hl, idx) => (
                              <div
                                key={idx}
                                className="px-2.5 py-1.5 rounded-xl bg-[#FDF6EC] border border-amber-200/80"
                              >
                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block leading-none">
                                  {hl.label}
                                </span>
                                <span className="text-xs font-extrabold text-[#244B3C] mt-0.5 block">
                                  {hl.value}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Compact Horizontally Scrollable Table */}
                        {hasTable && (
                          <div className="border border-slate-200 rounded-xl overflow-x-auto">
                            <table className="w-full text-[11px] text-left">
                              <thead className="bg-[#244B3C] text-white text-[10px] uppercase">
                                <tr>
                                  {ans!.columns.map((col, idx) => (
                                    <th
                                      key={idx}
                                      className="py-2 px-2.5 whitespace-nowrap font-bold"
                                    >
                                      {col}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ans!.rows.map((row, rIdx) => (
                                  <tr
                                    key={rIdx}
                                    className={
                                      rIdx % 2 === 0 ? "bg-white" : "bg-slate-50/70"
                                    }
                                  >
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className={`py-1.5 px-2.5 whitespace-nowrap ${
                                          cIdx === 0
                                            ? "font-semibold text-slate-900"
                                            : "text-slate-700"
                                        }`}
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* 1-Tap Export CSV / Print PDF */}
                        {canExport && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={exportingId === `${entry.id}_csv`}
                              onClick={() => handleExportCsv(entry)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {exportingId === `${entry.id}_csv` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5 text-[#244B3C]" />
                              )}
                              <span>Export CSV</span>
                            </button>
                            <button
                              type="button"
                              disabled={exportingId === `${entry.id}_pdf`}
                              onClick={() => handleExportPdf(entry)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#FDF6EC] hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {exportingId === `${entry.id}_pdf` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-amber-700" />
                              )}
                              <span>Print PDF</span>
                            </button>
                          </div>
                        )}

                        {/* Suggested Follow-up Chips */}
                        {ans?.suggested_followups &&
                          ans.suggested_followups.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                              {ans.suggested_followups.map((fup, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => submitPrompt(fup)}
                                  className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-[#FDF6EC] border border-slate-200 hover:border-amber-300 text-[#244B3C] text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  {fup}
                                </button>
                              ))}
                            </div>
                          )}
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs text-slate-600 flex items-center gap-2 shadow-sm">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#244B3C]" />
                      <span>Checking live ERP records...</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Clean Light Input Bar (with reserved action slot for Camera & Mic in next phases) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitPrompt(inputValue);
                }}
                style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
                className="bg-white border-t border-slate-200 px-3 pt-3 shrink-0"
              >
                <div className="flex items-center gap-2 bg-[#F8FAFC] border border-slate-300 focus-within:border-[#244B3C] focus-within:bg-white rounded-2xl px-3 py-1.5 transition-all">
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    disabled={isSending}
                    placeholder="Ask in English, Telugu, or Tenglish..."
                    className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm py-1.5 text-slate-900 placeholder-slate-400 outline-none"
                  />
                  {/* Reserved slot for Camera & Mic buttons in upcoming phases */}
                  <div
                    data-slot="future-media-actions"
                    className="flex items-center gap-1 shrink-0"
                  />
                  <button
                    type="submit"
                    disabled={!inputValue.trim() || isSending}
                    aria-label="Send message"
                    className="w-9 h-9 rounded-xl bg-[#244B3C] hover:opacity-95 disabled:opacity-35 text-white flex items-center justify-center shrink-0 transition-opacity"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
