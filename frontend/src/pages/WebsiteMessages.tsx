import React, { useState, useEffect } from "react";
import { Search, Calendar, Phone, User, Mail, Trash2, MessageSquare, X, Cloud, CloudOff, FileText, ArrowUpDown, Megaphone } from "lucide-react";
import { subscribeToContactMessages, deleteContactMessage, isFirebaseConfigured, ContactMessage } from "@/lib/firebase";
import { NoticesManager } from "@/components/NoticesManager";

interface WebsiteMessagesProps {
  initialTab?: "messages" | "notices";
}

export function WebsiteMessages({ initialTab = "messages" }: WebsiteMessagesProps) {
  const [activeTab, setActiveTab] = useState<"messages" | "notices">(initialTab);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<ContactMessage | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [actionLoading, setActionLoading] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteTargetName, setDeleteTargetName] = useState<string>("");

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Subscribe to contact messages
  useEffect(() => {
    const unsubscribe = subscribeToContactMessages((data) => {
      setMessages(data);
    });
    return () => unsubscribe();
  }, []);

  // Format date helper
  const formatDate = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  // Filter & Sort
  const filteredMessages = messages.filter((msg) =>
    msg.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    msg.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
    msg.message.toLowerCase().includes(searchQuery.toLowerCase())
  ).sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    return sortOrder === "desc" ? timeB - timeA : timeA - timeB;
  });

  const freshSelectedMessage = selectedMessage
    ? messages.find(m => m.id === selectedMessage.id) || selectedMessage
    : null;

  const handleDeleteClick = (id: string, name: string) => {
    setDeleteTargetId(id);
    setDeleteTargetName(name);
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setActionLoading(true);
    try {
      await deleteContactMessage(deleteTargetId);
      if (selectedMessage?.id === deleteTargetId) {
        setSelectedMessage(null);
      }
      setDeleteTargetId(null);
    } catch (error) {
      console.error("Failed to delete message:", error);
      alert("Failed to delete message.");
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-6">
      {/* Page Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 text-left">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-white tracking-tight">
              {activeTab === "notices" ? "Live Notice Board" : "Website Messages"}
            </h2>
            {isFirebaseConfigured ? (
              <span className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/30 px-2.5 py-0.5 rounded-full border border-emerald-900/30 font-medium">
                <Cloud className="w-3 h-3" /> Live
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] text-amber-400 bg-amber-950/30 px-2.5 py-0.5 rounded-full border border-amber-900/30 font-medium">
                <CloudOff className="w-3 h-3" /> Sandbox Mode
              </span>
            )}
          </div>
          <p className="text-slate-400 text-sm">
            {activeTab === "notices"
              ? "Post, edit, and delete official circulars shown on the public school website."
              : "Review inquiries and contact requests sent from the public website."}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setActiveTab("messages")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === "messages"
                  ? "bg-amber-500 text-slate-950 shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Messages</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("notices")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === "notices"
                  ? "bg-amber-500 text-slate-950 shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Notices</span>
            </button>
          </div>

          {activeTab === "messages" && (
            <button
              onClick={() => setSortOrder(sortOrder === "desc" ? "asc" : "desc")}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 rounded-xl text-sm transition-colors"
            >
              <ArrowUpDown className="w-4 h-4" />
              <span>Sort: {sortOrder === "desc" ? "Newest" : "Oldest"}</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === "notices" ? (
        <NoticesManager />
      ) : (
        <>
      {/* Main Split Interface */}
      <div className="flex-grow flex gap-6 min-h-[550px]">
        {/* Left Side: Message List */}
        <section className="flex-1 bg-slate-900/40 border border-slate-800/80 rounded-2xl p-4 flex flex-col gap-4 overflow-hidden min-w-[320px]">
          {/* Search bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by name, subject, or content..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-850 hover:border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 placeholder-slate-500 outline-none transition-all"
            />
          </div>

          {/* Scrollable list */}
          <div className="flex-grow overflow-y-auto pr-1 flex flex-col gap-2">
            {filteredMessages.length > 0 ? (
              filteredMessages.map((msg) => {
                const isSelected = freshSelectedMessage?.id === msg.id;
                
                return (
                  <div
                    key={msg.id}
                    onClick={() => setSelectedMessage(msg)}
                    className={`p-4 rounded-xl cursor-pointer border transition-all duration-200 flex items-start justify-between gap-4 text-left ${
                      isSelected
                        ? "bg-amber-500/10 border-amber-500/50 shadow-md shadow-amber-500/5"
                        : "bg-slate-950/40 border-slate-900 hover:border-slate-800 hover:bg-slate-900/20"
                    }`}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="font-semibold text-slate-100 text-sm sm:text-base truncate">
                          {msg.name}
                        </h4>
                        <span className="text-[10px] text-slate-500 shrink-0 font-mono">
                          {formatDate(msg.timestamp)}
                        </span>
                      </div>
                      <p className="text-amber-500 text-xs font-semibold truncate">{msg.subject}</p>
                      <p className="text-slate-400 text-xs line-clamp-2 mt-1 leading-relaxed">{msg.message}</p>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex-grow flex flex-col items-center justify-center text-slate-500 p-8">
                <MessageSquare className="w-10 h-10 mb-2 opacity-30 animate-bounce" />
                <p className="text-sm">No messages found matching your criteria.</p>
              </div>
            )}
          </div>
        </section>

        {/* Right Side: Message Detail Panel (Desktop) */}
        <section className="hidden lg:flex w-96 xl:w-[450px] bg-slate-900/40 border border-slate-800/80 rounded-2xl overflow-hidden shrink-0 flex-col">
          {freshSelectedMessage ? (
            <MessageDetails 
              msg={freshSelectedMessage} 
              onClose={() => setSelectedMessage(null)} 
              onDelete={handleDeleteClick}
              actionLoading={actionLoading}
              formatDate={formatDate}
            />
          ) : (
            <div className="flex-grow flex flex-col items-center justify-center text-slate-500 p-8">
              <Mail className="w-12 h-12 mb-3 opacity-30 animate-pulse text-amber-500" />
              <h3 className="font-semibold text-slate-300 mb-1">Select a Message</h3>
              <p className="text-xs text-center text-slate-400 max-w-xs">
                Select an inquiry from the panel to read the full context, access sender details, and manage conversation threads.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Slide-up Drawer (Mobile) */}
      {freshSelectedMessage && (
        <div className="lg:hidden fixed inset-0 z-[60] flex flex-col justify-end bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border-t border-slate-850 rounded-t-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-850">
              <span className="text-xs uppercase font-bold tracking-widest text-amber-500">Website Message</span>
              <button
                onClick={() => setSelectedMessage(null)}
                className="p-1.5 bg-slate-950/50 hover:bg-slate-950 rounded-full text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-grow p-6">
              <MessageDetails 
                msg={freshSelectedMessage} 
                onClose={() => setSelectedMessage(null)} 
                onDelete={handleDeleteClick}
                actionLoading={actionLoading}
                formatDate={formatDate}
                isMobile 
              />
            </div>
          </div>
        </div>
      )}

      {/* Glassmorphic Delete Confirmation Modal */}
      {deleteTargetId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900/85 backdrop-blur-xl border border-slate-800 rounded-2xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/30">
              <h3 className="font-bold text-white text-base tracking-tight">Confirm Deletion</h3>
              <button
                onClick={() => setDeleteTargetId(null)}
                className="p-1.5 bg-slate-950/50 hover:bg-slate-950 rounded-full text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 flex flex-col gap-4 text-left">
              <p className="text-sm text-slate-350">
                Are you sure you want to permanently delete this message from <strong className="text-white">{deleteTargetName}</strong>? This action cannot be undone.
              </p>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-800 bg-slate-950/30 flex justify-end gap-3">
              <button
                onClick={() => setDeleteTargetId(null)}
                className="px-4 py-2 bg-slate-850 hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-sm transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={actionLoading}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:hover:bg-rose-600 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all shadow flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}

// Subcomponent for details
interface MessageDetailsProps {
  msg: ContactMessage;
  onClose: () => void;
  onDelete: (id: string, name: string) => void;
  actionLoading: boolean;
  formatDate: (d: string) => string;
  isMobile?: boolean;
}

function MessageDetails({ msg, onClose, onDelete, actionLoading, formatDate, isMobile = false }: MessageDetailsProps) {
  return (
    <div className="flex flex-col h-full gap-6">
      {/* Top Header */}
      {!isMobile && (
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-900 bg-slate-950/40">
          <span className="text-xs uppercase font-bold tracking-widest text-amber-500">Sender Details</span>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Details Area */}
      <div className={`flex flex-col gap-6 overflow-y-auto text-left ${!isMobile ? "p-5 pt-0" : ""}`}>
        <div>
          <h3 className="text-xl font-bold text-white">{msg.name}</h3>
          <span className="text-xs text-slate-500 font-mono mt-0.5">ID: {msg.id}</span>
        </div>

        <div className="border-t border-slate-900 my-1"></div>

        {/* Sender details */}
        <div className="grid grid-cols-1 gap-3 text-sm">
          <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
            <span className="text-xs text-slate-500 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-amber-500" /> Phone Number
            </span>
            <a href={`tel:${msg.phone}`} className="font-semibold text-slate-200 hover:text-amber-500 transition-colors">
              {msg.phone}
            </a>
          </div>

          {msg.email && (
            <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-amber-500" /> Email Address
              </span>
              <a href={`mailto:${msg.email}`} className="font-semibold text-slate-200 hover:text-amber-500 transition-colors break-all">
                {msg.email}
              </a>
            </div>
          )}

          <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
            <span className="text-xs text-slate-500 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-amber-500" /> Received Stamp
            </span>
            <span className="font-semibold text-slate-300">
              {formatDate(msg.timestamp)}
            </span>
          </div>
        </div>

        <div className="border-t border-slate-900 my-2"></div>

        {/* Message Content */}
        <div className="flex flex-col gap-3">
          <h4 className="text-xs uppercase font-bold tracking-wider text-slate-400">Subject</h4>
          <p className="text-amber-500 font-bold text-sm bg-slate-950/40 p-3 rounded-xl border border-slate-900/50">
            {msg.subject || "No Subject Specified"}
          </p>

          <h4 className="text-xs uppercase font-bold tracking-wider text-slate-400 mt-2">Message Body</h4>
          <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-900/50 text-slate-300 text-sm whitespace-pre-wrap leading-relaxed">
            {msg.message}
          </div>
        </div>

        <div className="border-t border-slate-900 my-2"></div>

        {/* Delete Trigger Button */}
        <button
          onClick={() => onDelete(msg.id, msg.name)}
          disabled={actionLoading}
          className={`w-full py-3 bg-rose-950/40 hover:bg-rose-950/70 text-rose-450 border border-rose-900/50 font-bold rounded-xl flex items-center justify-center gap-2 transition-all ${
            actionLoading
              ? "opacity-40 cursor-not-allowed"
              : "hover:-translate-y-0.5 active:translate-y-0"
          }`}
        >
          <Trash2 className="w-4 h-4" />
          <span>Prune Resolved Conversation</span>
        </button>
      </div>
    </div>
  );
}
