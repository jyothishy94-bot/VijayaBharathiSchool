import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  Bell,
  Calendar,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpSelect } from "@/components/ErpSelect";
import {
  ErpUser,
  getStoredErpToken,
  getStoredErpUser,
  subscribeErpDataUpdated,
} from "@/lib/erpApi";
import {
  createNotice,
  deleteNotice,
  fetchNotices,
  SchoolNotice,
} from "@/lib/firebase";

const NOTICE_CATEGORIES = ["CIRCULAR", "HOLIDAY", "EVENT", "URGENT", "EXAM"] as const;

const getTodayIsoDate = () => new Date().toLocaleDateString("en-CA");

const getCategoryBadgeStyle = (category: string) => {
  const upper = (category || "").toUpperCase();
  if (upper === "URGENT" || upper === "EXAM") {
    return "bg-rose-50 border-rose-200 text-rose-700";
  }
  if (upper === "HOLIDAY") {
    return "bg-amber-50 border-amber-200 text-amber-700";
  }
  if (upper === "EVENT") {
    return "bg-emerald-50 border-emerald-200 text-emerald-700";
  }
  return "bg-sky-50 border-sky-200 text-sky-700";
};

export default function ErpNotices() {
  const [, setLocation] = useLocation();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());
  const [notices, setNotices] = useState<SchoolNotice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [category, setCategory] = useState<string>("CIRCULAR");
  const [date, setDate] = useState<string>(getTodayIsoDate);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });
  const [confirmAction, setConfirmAction] = useState<
    | null
    | { type: "create" }
    | { type: "delete"; notice: SchoolNotice }
  >(null);

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
    }
  }, [user, setLocation]);

  const loadNotices = async () => {
    setIsLoading(true);
    try {
      const list = await fetchNotices();
      setNotices(list);
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || "Failed to load notices.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadNotices();
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    return subscribeErpDataUpdated(["notices"], () => {
      void loadNotices();
    });
  }, [user]);

  if (!user) return null;

  const canManage = user.role === "principal" || user.role === "teacher";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback({ type: null, text: "" });

    if (!title.trim() || !description.trim()) {
      setFeedback({
        type: "error",
        text: "Please enter both a notice title and message.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createNotice({
        category,
        title: title.trim(),
        description: description.trim(),
        date: date || getTodayIsoDate(),
      });
      setNotices((prev) =>
        [created, ...prev].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      );
      setTitle("");
      setDescription("");
      setCategory("CIRCULAR");
      setDate(getTodayIsoDate());
      setFeedback({
        type: "success",
        text: "Notice published and live on the school notice ticker.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || "Failed to publish notice.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (noticeId: string) => {
    setDeletingId(noticeId);
    setFeedback({ type: null, text: "" });
    try {
      await deleteNotice(noticeId);
      setNotices((prev) => prev.filter((item) => item.id !== noticeId));
      setFeedback({
        type: "success",
        text: "Notice removed.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err.message || "Failed to delete notice.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <ErpLayout user={user} title="School Notices" showBack noticeCount={notices.length}>
      {/* Banner */}
      <div className="bg-[#E3F2FD] border border-sky-200 rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#0284C7] text-white flex items-center justify-center shrink-0 shadow-sm">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif font-bold text-base text-slate-900 truncate">
              Live School Notice Board
            </h2>
            <p className="text-xs text-slate-600 truncate">
              {canManage
                ? "Post or remove circulars synced across ERP & Website"
                : "Official school circulars and announcements"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadNotices}
          disabled={isLoading}
          className="p-2 rounded-xl bg-white border border-sky-200 text-slate-700 hover:bg-sky-50 shrink-0"
          aria-label="Refresh notices"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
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
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Post New Notice Form (Principal & Teacher) */}
      {canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFeedback({ type: null, text: "" });
            if (!title.trim() || !description.trim()) {
              setFeedback({
                type: "error",
                text: "Please enter both a notice title and message.",
              });
              return;
            }
            setConfirmAction({ type: "create" });
          }}
          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="font-serif font-bold text-sm text-[#244B3C]">
              Post New Notice
            </h3>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Updates Live Ticker
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Category / Priority
              </label>
              <ErpSelect
                label="Select Notice Category"
                value={category}
                onChange={setCategory}
                options={NOTICE_CATEGORIES.map((cat) => ({
                  value: cat,
                  label: cat,
                }))}
                className="px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs font-semibold text-slate-900 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Notice Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Parent-Teacher Meet Schedule"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Message / Content *
            </label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write circular details for students, parents, and staff..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none resize-y"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Publishing...</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Publish Notice</span>
              </>
            )}
          </button>
        </form>
      )}

      {/* Published Notices List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-serif font-bold text-sm text-slate-900">
            Published Circulars ({notices.length})
          </h3>
        </div>

        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
            <span className="text-xs font-medium">Loading notices...</span>
          </div>
        ) : notices.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
            No notices published right now.
          </div>
        ) : (
          notices.map((notice) => (
            <div
              key={notice.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${getCategoryBadgeStyle(
                      notice.category
                    )}`}
                  >
                    {notice.category}
                  </span>
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {notice.date}
                  </span>
                </div>
                <h4 className="font-bold text-sm text-slate-900">{notice.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">
                  {notice.content || notice.description}
                </p>
              </div>

              {canManage && (
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: "delete", notice })}
                  disabled={deletingId === notice.id}
                  className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 shrink-0 disabled:opacity-50"
                  aria-label="Delete notice"
                >
                  {deletingId === notice.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <ErpConfirmModal
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === "create"
            ? "Publish School Notice?"
            : "Delete School Notice?"
        }
        description={
          confirmAction?.type === "create"
            ? "This circular will be published immediately to the live website notice ticker and parent portal."
            : "This notice will be permanently removed from the school notice board."
        }
        summary={
          confirmAction?.type === "create"
            ? `${category} • ${date} — ${title.trim()}`
            : confirmAction?.type === "delete"
              ? `${confirmAction.notice.category} • ${confirmAction.notice.date} — ${confirmAction.notice.title}`
              : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone={confirmAction?.type === "delete" ? "danger" : "save"}
        isBusy={isSubmitting || Boolean(deletingId)}
        onCancel={() => {
          if (!isSubmitting && !deletingId) {
            setConfirmAction(null);
          }
        }}
        onConfirm={async () => {
          if (!confirmAction) return;
          if (confirmAction.type === "create") {
            await handleCreate({ preventDefault: () => {} } as React.FormEvent);
          } else {
            await handleDelete(confirmAction.notice.id);
          }
          setConfirmAction(null);
        }}
      />
    </ErpLayout>
  );
}
