import React, { useEffect, useState } from "react";
import {
  ArrowUpDown,
  Calendar,
  Mail,
  MessageSquare,
  Phone,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  ContactMessage,
  deleteContactMessage,
  getAdminAuthHeaders,
  getBackendUrl,
  subscribeToContactMessages,
} from "@/lib/firebase";
import { subscribeErpDataUpdated } from "@/lib/erpApi";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { WebsiteSubShell } from "./WebsiteSubShell";

const formatDate = (isoString: string) => {
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function WebsiteMessagesPage() {
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [selectedMsg, setSelectedMsg] = useState<ContactMessage | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const unsubscribe = subscribeToContactMessages((data) => {
      setMessages(data);
    });
    const unsubSync = subscribeErpDataUpdated(["messages"], async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const res = await fetch(getBackendUrl("/api/admin/messages"), {
          headers: authHeaders,
          cache: "no-store",
        });
        if (res.ok) {
          const fresh = await res.json();
          if (Array.isArray(fresh)) setMessages(fresh);
        }
      } catch {
        // Ignore live refresh failure
      }
    });
    return () => {
      unsubscribe();
      unsubSync();
    };
  }, []);

  const filtered = messages
    .filter((m) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const tA = new Date(a.timestamp).getTime();
      const tB = new Date(b.timestamp).getTime();
      return sortOrder === "desc" ? tB - tA : tA - tB;
    });

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    setDeleting(true);
    setErrorMsg("");
    try {
      await deleteContactMessage(confirmDeleteId);
      if (selectedMsg?.id === confirmDeleteId) {
        setSelectedMsg(null);
      }
      setConfirmDeleteId(null);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to delete message.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <WebsiteSubShell title="Website Messages" subtitle={`${messages.length} Inbox`}>
      {/* Search & Sort */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sender, subject, or message..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-xs text-slate-900 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setSortOrder((s) => (s === "desc" ? "asc" : "desc"))}
          className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1 shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>{sortOrder === "desc" ? "Newest" : "Oldest"}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {errorMsg}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
          <MessageSquare className="w-8 h-8 mx-auto mb-2 text-slate-300" />
          <p className="text-xs font-medium">No website messages found.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((msg) => (
            <button
              key={msg.id}
              type="button"
              onClick={() => setSelectedMsg(msg)}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm text-left space-y-1.5 active:scale-[0.99] transition-transform"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-slate-900 truncate">{msg.name}</h3>
                <span className="text-[10px] text-slate-500 shrink-0">
                  {formatDate(msg.timestamp)}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#244B3C] truncate">
                {msg.subject || "No Subject"}
              </p>
              <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                {msg.message}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Message Detail Modal */}
      {selectedMsg && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl w-full max-w-lg max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-[#FDF6EC]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#244B3C]">
                  Website Inquiry
                </p>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  {selectedMsg.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMsg(null)}
                className="p-1.5 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#244B3C]" /> Phone
                  </span>
                  <a
                    href={`tel:${selectedMsg.phone}`}
                    className="font-semibold text-[#1d4ed8] mt-0.5 block"
                  >
                    {selectedMsg.phone}
                  </a>
                </div>

                {selectedMsg.email && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#244B3C]" /> Email
                    </span>
                    <a
                      href={`mailto:${selectedMsg.email}`}
                      className="font-semibold text-[#1d4ed8] mt-0.5 block break-all"
                    >
                      {selectedMsg.email}
                    </a>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#244B3C]" /> Received
                </span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {formatDate(selectedMsg.timestamp)}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p className="text-[11px] font-bold uppercase text-slate-500">
                  {selectedMsg.subject || "No Subject"}
                </p>
                <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {selectedMsg.message}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setConfirmDeleteId(selectedMsg.id)}
                className="w-full py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Message</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ErpConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="Delete Message?"
        description="This will permanently remove the inquiry from the website inbox."
        summary={
          confirmDeleteId
            ? (() => {
                const msg = messages.find((m) => m.id === confirmDeleteId);
                return msg ? `${msg.name} — ${msg.subject || "Contact Inquiry"}` : undefined;
              })()
            : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="danger"
        isBusy={deleting}
        onCancel={() => {
          if (!deleting) setConfirmDeleteId(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </WebsiteSubShell>
  );
}
