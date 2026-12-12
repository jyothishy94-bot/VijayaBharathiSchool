import React, { useState, useEffect } from "react";
import {
  Megaphone,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  X,
  Calendar,
  Save
} from "lucide-react";
import {
  fetchNotices,
  createNotice,
  updateNotice,
  deleteNotice,
  SchoolNotice
} from "@/lib/firebase";

const NOTICE_CATEGORIES = ["HOLIDAY", "CIRCULAR", "EVENT", "URGENT"] as const;

const getTodayIsoDate = () => new Date().toLocaleDateString("en-CA");

const getCategoryBadgeClass = (category: string) => {
  const upper = (category || "").toUpperCase();
  if (upper === "URGENT" || upper === "EXAM") {
    return "bg-rose-950/50 border-rose-800/60 text-rose-400";
  }
  if (upper === "HOLIDAY") {
    return "bg-amber-950/50 border-amber-800/60 text-amber-400";
  }
  return "bg-sky-950/50 border-sky-800/60 text-sky-400";
};

export function NoticesManager() {
  const [notices, setNotices] = useState<SchoolNotice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("CIRCULAR");
  const [date, setDate] = useState<string>(getTodayIsoDate);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | null;
    text: string;
  }>({ type: null, text: "" });

  const loadNotices = async () => {
    setIsLoading(true);
    try {
      const data = await fetchNotices();
      setNotices(data);
    } catch (err: any) {
      setStatusMessage({
        type: "error",
        text: `Failed to load notices: ${err.message || "Unknown error"}`
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadNotices();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setCategory("CIRCULAR");
    setDate(getTodayIsoDate());
    setTitle("");
    setDescription("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setStatusMessage({
        type: "error",
        text: "Please enter both a notice title and message/description."
      });
      return;
    }

    setIsSubmitting(true);
    setStatusMessage({ type: null, text: "" });

    try {
      if (editingId) {
        const updated = await updateNotice(editingId, {
          category,
          title: title.trim(),
          description: description.trim(),
          date: date || getTodayIsoDate()
        });
        setNotices((prev) =>
          prev
            .map((item) => (item.id === editingId ? updated : item))
            .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
        );
        resetForm();
        setStatusMessage({
          type: "success",
          text: "Notice updated and synced to the Live Notice Board."
        });
      } else {
        const created = await createNotice({
          category,
          title: title.trim(),
          description: description.trim(),
          date: date || getTodayIsoDate()
        });
        setNotices((prev) =>
          [created, ...prev].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
        );
        resetForm();
        setStatusMessage({
          type: "success",
          text: "New notice posted to the Live Notice Board."
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: "error",
        text: `Failed to save notice: ${err.message || "Unknown error"}`
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditClick = (notice: SchoolNotice) => {
    setEditingId(notice.id);
    setCategory((notice.category || "CIRCULAR").toUpperCase());
    setDate(notice.date || getTodayIsoDate());
    setTitle(notice.title || "");
    setDescription(notice.description || notice.content || "");
    setStatusMessage({ type: null, text: "" });
  };

  const handleDeleteClick = async (noticeId: string) => {
    setDeletingId(noticeId);
    setStatusMessage({ type: null, text: "" });

    try {
      await deleteNotice(noticeId);
      setNotices((prev) => prev.filter((item) => item.id !== noticeId));
      if (editingId === noticeId) {
        resetForm();
      }
      setStatusMessage({
        type: "success",
        text: "Notice deleted from the Live Notice Board."
      });
    } catch (err: any) {
      setStatusMessage({
        type: "error",
        text: `Failed to delete notice: ${err.message || "Unknown error"}`
      });
    } finally {
      setDeletingId(null);
    }
  };

  const categoryOptions = NOTICE_CATEGORIES.includes(category as any)
    ? [...NOTICE_CATEGORIES]
    : [category, ...NOTICE_CATEGORIES];

  return (
    <div className="flex flex-col gap-6">
      {/* Status Banner */}
      {statusMessage.text && (
        <div
          className={`p-4 rounded-xl text-sm border flex items-start gap-2.5 text-left ${
            statusMessage.type === "success"
              ? "bg-emerald-950/30 border-emerald-900/30 text-emerald-400"
              : "bg-rose-950/30 border-rose-900/30 text-rose-400"
          }`}
        >
          {statusMessage.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <h5 className="font-semibold">
              {statusMessage.type === "success" ? "Notice Board Updated" : "Notice Action Failed"}
            </h5>
            <p className="text-xs mt-0.5 leading-relaxed">{statusMessage.text}</p>
          </div>
        </div>
      )}

      {/* Create / Edit Notice Form */}
      <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-5 md:p-6 flex flex-col gap-4 text-left">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-100 text-sm">
                {editingId ? "Edit Notice" : "Post New Notice"}
              </h3>
              <p className="text-xs text-slate-400">
                Updates appear immediately on the website&apos;s Live Notice Board.
              </p>
            </div>
          </div>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel Edit</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-400">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="px-3.5 py-2.5 bg-slate-950 border border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 outline-none"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-400">Notice Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="px-3.5 py-2.5 bg-slate-950 border border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-400">Notice Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. Summer Vacation Schedule 2026"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="px-3.5 py-2.5 bg-slate-950 border border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 placeholder-slate-500 outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-400">Message / Description *</label>
            <textarea
              required
              rows={3}
              placeholder="Write the circular or announcement details for parents and students..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3.5 py-2.5 bg-slate-950 border border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 placeholder-slate-500 outline-none resize-y"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-2 transition-all shadow-md shadow-amber-500/10"
            >
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : editingId ? (
                <Save className="w-4 h-4" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? "Saving..."
                  : editingId
                  ? "Save Changes"
                  : "Post Notice"}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Live Notices List */}
      <section className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-5 md:p-6 flex flex-col gap-4 text-left">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-slate-100 text-sm">Published Notices</h3>
            <span className="text-[11px] font-mono bg-slate-950 border border-slate-800 text-slate-400 px-2 py-0.5 rounded-full">
              {notices.length}
            </span>
          </div>

          <button
            type="button"
            onClick={loadNotices}
            disabled={isLoading}
            className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-10 gap-2 text-slate-400 text-sm">
            <RefreshCw className="w-4 h-4 animate-spin text-amber-500" />
            <span>Loading live notices...</span>
          </div>
        ) : notices.length > 0 ? (
          <div className="flex flex-col gap-3">
            {notices.map((notice) => (
              <div
                key={notice.id}
                className="p-4 bg-slate-950/50 border border-slate-800/80 rounded-xl flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${getCategoryBadgeClass(
                        notice.category
                      )}`}
                    >
                      {notice.category}
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {notice.date}
                    </span>
                  </div>
                  <h4 className="font-bold text-slate-100 text-sm">{notice.title}</h4>
                  <p className="text-xs text-slate-400 leading-relaxed whitespace-pre-wrap">
                    {notice.description || notice.content}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditClick(notice)}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700/70 text-amber-400 font-semibold rounded-lg text-xs flex items-center gap-1.5 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteClick(notice.id)}
                    disabled={deletingId === notice.id}
                    className="px-3 py-1.5 bg-rose-950/40 hover:bg-rose-950/70 border border-rose-900/50 text-rose-400 font-semibold rounded-lg text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {deletingId === notice.id ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-10 text-center text-slate-500 text-sm border border-dashed border-slate-800 rounded-xl">
            No notices published right now. Use the form above to post one.
          </div>
        )}
      </section>
    </div>
  );
}
