import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  LogOut,
  ShieldAlert,
  X,
} from "lucide-react";

export type ErpConfirmTone = "save" | "warning" | "danger" | "logout";

export interface ErpConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  summary?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ErpConfirmTone;
  isBusy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ErpConfirmModal({
  isOpen,
  title,
  description,
  summary,
  confirmLabel = "Confirm",
  cancelLabel = "Recheck",
  tone = "save",
  isBusy = false,
  onConfirm,
  onCancel,
}: ErpConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isBusy, onCancel]);

  if (!isOpen || typeof document === "undefined") return null;

  const isDestructive = tone === "danger" || tone === "logout";
  const iconBgClass =
    tone === "danger" || tone === "logout"
      ? "bg-rose-50 text-rose-600 border-rose-200"
      : tone === "warning"
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-emerald-50 text-[#244B3C] border-emerald-200";

  const confirmBtnClass = isDestructive
    ? "bg-rose-600 hover:bg-rose-700 text-white"
    : "bg-[#244B3C] hover:opacity-95 text-white";

  const Icon =
    tone === "logout"
      ? LogOut
      : tone === "danger"
        ? ShieldAlert
        : tone === "warning"
          ? AlertTriangle
          : CheckCircle2;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-3 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        <div className="bg-[#FDF6EC] border-b border-amber-200/80 px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${iconBgClass}`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <h3 className="font-serif font-bold text-sm sm:text-base text-slate-900 truncate">
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            aria-label="Close confirmation"
            className="w-7 h-7 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <p className="text-slate-700 leading-relaxed">{description}</p>

          {summary && (
            <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 font-semibold leading-relaxed whitespace-pre-line">
              {summary}
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onConfirm()}
              className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-60 ${confirmBtnClass}`}
            >
              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
