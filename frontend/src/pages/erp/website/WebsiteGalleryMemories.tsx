import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  EyeOff,
  Images,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import { getAdminAuthHeaders, getBackendUrl } from "@/lib/firebase";
import { subscribeErpDataUpdated } from "@/lib/erpApi";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { WebsiteSubShell } from "./WebsiteSubShell";

type MemoryStatus = "pending" | "approved" | "rejected" | "declined";
type FilterTab = "pending" | "approved" | "all";

interface GalleryMemoryItem {
  id: string;
  name: string;
  relationship: string;
  title: string;
  text: string;
  image: string;
  status: MemoryStatus;
  createdAt: string;
}

function normalizeMemoryItem(raw: any): GalleryMemoryItem {
  const statusRaw = String(raw?.status || "pending").trim().toLowerCase();
  const status: MemoryStatus =
    statusRaw === "approved"
      ? "approved"
      : statusRaw === "rejected" || statusRaw === "declined"
        ? "rejected"
        : "pending";

  return {
    id: String(raw?.id || ""),
    name: String(raw?.name || raw?.fullName || raw?.authorName || "Anonymous").trim(),
    relationship: String(
      raw?.relationship ||
        raw?.relationshipOrBatch ||
        raw?.role ||
        raw?.relation ||
        raw?.batch ||
        ""
    ).trim(),
    title: String(raw?.title || "").trim(),
    text: String(
      raw?.text || raw?.memoryProse || raw?.caption || raw?.message || ""
    ).trim(),
    image: String(raw?.image || raw?.photoUrl || raw?.imageUrl || "").trim(),
    status,
    createdAt: String(raw?.submissionDate || raw?.createdAt || "").trim(),
  };
}

function formatDate(isoString: string): string {
  if (!isoString) return "Recently submitted";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function WebsiteGalleryMemories() {
  const [memories, setMemories] = useState<GalleryMemoryItem[]>([]);
  const [filterTab, setFilterTab] = useState<FilterTab>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [previewItem, setPreviewItem] = useState<GalleryMemoryItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GalleryMemoryItem | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{
    item: GalleryMemoryItem;
    nextStatus: "approved" | "rejected";
  } | null>(null);

  const fetchAllMemories = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const authHeaders = await getAdminAuthHeaders();
      const res = await fetch(getBackendUrl("/api/admin/gallery-memories"), {
        method: "GET",
        headers: authHeaders,
        cache: "no-store",
      });

      if (res.ok) {
        const data = await res.json();
        const normalized = Array.isArray(data) ? data.map(normalizeMemoryItem) : [];
        setMemories(normalized);
        setErrorMsg("");
        return;
      }

      if (res.status === 404 || res.status === 405) {
        const [pendingRes, approvedRes] = await Promise.all([
          fetch(getBackendUrl("/api/memories/pending"), {
            headers: authHeaders,
            cache: "no-store",
          }),
          fetch(getBackendUrl("/api/memories/approved"), {
            cache: "no-store",
          }),
        ]);
        const merged = new Map<string, GalleryMemoryItem>();
        if (pendingRes.ok) {
          const pData = await pendingRes.json();
          if (Array.isArray(pData)) {
            pData.map(normalizeMemoryItem).forEach((m) => merged.set(m.id, m));
          }
        }
        if (approvedRes.ok) {
          const aData = await approvedRes.json();
          if (Array.isArray(aData)) {
            aData.map(normalizeMemoryItem).forEach((m) => merged.set(m.id, m));
          }
        }
        setMemories(Array.from(merged.values()));
        setErrorMsg("");
        return;
      }

      throw new Error(`Failed to load gallery memories (${res.status})`);
    } catch (err: any) {
      if (!silent) {
        setErrorMsg(err?.message || "Failed to load gallery memories.");
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAllMemories(false);
    const interval = setInterval(() => {
      fetchAllMemories(true);
    }, 4500);
    const unsub = subscribeErpDataUpdated(["memories", "admissions"], () => {
      fetchAllMemories(true);
    });
    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [fetchAllMemories]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    for (const m of memories) {
      if (m.status === "pending") pending += 1;
      else if (m.status === "approved") approved += 1;
    }
    return {
      pending,
      approved,
      all: memories.length,
    };
  }, [memories]);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((item) => {
      if (filterTab === "pending" && item.status !== "pending") return false;
      if (filterTab === "approved" && item.status !== "approved") return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.relationship.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.text.toLowerCase().includes(q)
      );
    });
  }, [memories, filterTab, searchQuery]);

  const handleUpdateStatus = async (
    item: GalleryMemoryItem,
    nextStatus: "approved" | "rejected"
  ) => {
    setBusyId(item.id);
    setErrorMsg("");
    try {
      const authHeaders = await getAdminAuthHeaders();
      let res = await fetch(getBackendUrl("/api/admin/gallery-memories/status"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({ id: item.id, status: nextStatus }),
      });

      if (res.status === 404 || res.status === 405) {
        res = await fetch(getBackendUrl(`/api/memories/${encodeURIComponent(item.id)}`), {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders,
          },
          body: JSON.stringify({
            status: nextStatus === "rejected" ? "declined" : nextStatus,
          }),
        });
      }

      if (!res.ok) {
        throw new Error(`Failed to update memory status (${res.status})`);
      }

      setMemories((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, status: nextStatus } : m))
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update gallery memory.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setBusyId(targetId);
    setErrorMsg("");
    try {
      const authHeaders = await getAdminAuthHeaders();
      let res = await fetch(getBackendUrl("/api/admin/gallery-memories/delete"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({ id: targetId }),
      });

      if (res.status === 404 || res.status === 405) {
        res = await fetch(getBackendUrl(`/api/memories/${encodeURIComponent(targetId)}`), {
          method: "DELETE",
          headers: authHeaders,
        });
      }

      if (!res.ok) {
        throw new Error(`Failed to delete memory (${res.status})`);
      }

      setMemories((prev) => prev.filter((m) => m.id !== targetId));
      if (previewItem?.id === targetId) {
        setPreviewItem(null);
      }
      setDeleteTarget(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to delete gallery memory.");
    } finally {
      setBusyId(null);
    }
  };

  const filterOptions: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: "pending", label: "Pending", count: counts.pending },
    { key: "approved", label: "Approved", count: counts.approved },
    { key: "all", label: "All", count: counts.all },
  ];

  return (
    <WebsiteSubShell
      title="Gallery Memories"
      subtitle={`${counts.pending} Pending • ${counts.approved} Live`}
    >
      {/* Filter Pills */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-3 gap-1.5 shadow-sm">
        {filterOptions.map((opt) => {
          const isActive = filterTab === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setFilterTab(opt.key)}
              className={`py-2 px-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                isActive
                  ? "bg-[#244B3C] text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {opt.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Refresh Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search author, batch, or memory text..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs text-slate-900 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => fetchAllMemories(true)}
          disabled={isRefreshing}
          className="px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600 shadow-sm">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading gallery memories...</span>
        </div>
      ) : filteredMemories.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 shadow-sm space-y-2">
          <div className="w-12 h-12 rounded-full bg-[#FEF3C7] text-[#D97706] flex items-center justify-center mx-auto">
            <Images className="w-6 h-6" />
          </div>
          <h3 className="font-serif font-bold text-sm text-slate-900">
            {filterTab === "pending"
              ? "No Pending Submissions"
              : filterTab === "approved"
                ? "No Approved Memories Yet"
                : "No Gallery Memories Found"}
          </h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
            {searchQuery.trim()
              ? "Try clearing your search filter to view submitted memories."
              : "Stories and photos shared on the public website Gallery will appear here for moderation."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredMemories.map((item) => {
            const isBusy = busyId === item.id;
            const hasImage = Boolean(item.image) && !brokenImages[item.id];
            const statusBadge =
              item.status === "approved"
                ? {
                    label: "Approved",
                    cls: "bg-emerald-50 border-emerald-200 text-emerald-700",
                  }
                : item.status === "rejected" || item.status === "declined"
                  ? {
                      label: "Rejected",
                      cls: "bg-rose-50 border-rose-200 text-rose-700",
                    }
                  : {
                      label: "Pending",
                      cls: "bg-amber-50 border-amber-200 text-amber-700",
                    };

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
              >
                {/* Header: Submitter, Role/Batch, Date & Status Pill */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-bold text-sm text-slate-900 truncate">
                        {item.name}
                      </h3>
                      {item.relationship && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#92400E]">
                          {item.relationship}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>{formatDate(item.createdAt)}</span>
                    </p>
                  </div>

                  <span
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${statusBadge.cls}`}
                  >
                    {statusBadge.label}
                  </span>
                </div>

                {/* Photo Preview (tap to enlarge) */}
                {hasImage ? (
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="relative w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-50 group block text-left"
                  >
                    <img
                      src={item.image}
                      alt={item.title || item.name}
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                      }
                      className="w-full max-h-56 object-cover"
                    />
                    <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/70 text-white text-[10px] font-semibold backdrop-blur-sm">
                      <ZoomIn className="w-3 h-3" />
                      Tap to preview
                    </span>
                  </button>
                ) : item.image ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500 flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>Photo preview unavailable (text memory preserved)</span>
                  </div>
                ) : null}

                {/* Title & Full Memory Description */}
                <div className="space-y-1">
                  {item.title && item.title !== item.text && (
                    <h4 className="font-serif font-bold text-sm text-slate-900">
                      {item.title}
                    </h4>
                  )}
                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {item.text || "No description provided."}
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  {item.status !== "approved" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setStatusConfirm({ item, nextStatus: "approved" })}
                      className="flex-1 min-w-[130px] py-2 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Approve &amp; Publish</span>
                    </button>
                  )}

                  {(item.status === "approved" || item.status === "pending") && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setStatusConfirm({ item, nextStatus: "rejected" })}
                      className="flex-1 min-w-[115px] py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hide / Reject</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setDeleteTarget(item)}
                    className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full-size Photo Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 backdrop-blur-sm p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[88vh] flex flex-col shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-[#FDF6EC]">
              <div className="min-w-0">
                <p className="font-bold text-sm text-slate-900 truncate">
                  {previewItem.name}
                </p>
                {previewItem.relationship && (
                  <p className="text-[11px] text-amber-800 font-medium truncate">
                    {previewItem.relationship}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center overflow-auto">
              <img
                src={previewItem.image}
                alt={previewItem.title || previewItem.name}
                className="max-w-full max-h-[60vh] object-contain rounded-xl border border-slate-200"
              />
            </div>
            {previewItem.text && (
              <div className="px-4 py-3 border-t border-slate-200 bg-white text-xs text-slate-700 leading-relaxed">
                {previewItem.text}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Status Change Confirmation Modal */}
      <ErpConfirmModal
        isOpen={Boolean(statusConfirm)}
        title={
          statusConfirm?.nextStatus === "approved"
            ? "Approve & Publish Memory?"
            : "Hide / Reject Memory?"
        }
        description={
          statusConfirm?.nextStatus === "approved"
            ? "This memory will become visible on the public school gallery page."
            : "This memory will be hidden from the public school gallery."
        }
        summary={
          statusConfirm
            ? `${statusConfirm.item.name}${statusConfirm.item.relationship ? ` • ${statusConfirm.item.relationship}` : ""}`
            : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone={statusConfirm?.nextStatus === "approved" ? "save" : "warning"}
        isBusy={Boolean(statusConfirm && busyId === statusConfirm.item.id)}
        onCancel={() => {
          if (!busyId) setStatusConfirm(null);
        }}
        onConfirm={async () => {
          if (!statusConfirm) return;
          await handleUpdateStatus(statusConfirm.item, statusConfirm.nextStatus);
          setStatusConfirm(null);
        }}
      />

      {/* Delete Confirmation Modal */}
      <ErpConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Memory?"
        description="This permanently deletes the gallery submission and cannot be undone."
        summary={
          deleteTarget
            ? `${deleteTarget.name}${deleteTarget.relationship ? ` • ${deleteTarget.relationship}` : ""}`
            : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="danger"
        isBusy={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onCancel={() => {
          if (!busyId) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </WebsiteSubShell>
  );
}
