import React, { useEffect, useState } from "react";
import {
  ArrowUpDown,
  Calendar,
  Check,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  deleteAdmissionApplication,
  getAdminAuthHeaders,
  getBackendUrl,
  StudentAdmission,
  subscribeToAdmissions,
  updateAdmissionStatus,
} from "@/lib/firebase";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { subscribeErpDataUpdated } from "@/lib/erpApi";
import { WebsiteSubShell } from "./WebsiteSubShell";

interface PendingMemory {
  id: string;
  name: string;
  relationship?: string;
  text: string;
  image?: string;
}

const calculateDecimalAge = (birthDate: string): number | null => {
  if (!birthDate) return null;
  const birth = new Date(birthDate);
  if (isNaN(birth.getTime())) return null;
  const baseline = new Date("2026-06-01");
  const diffTime = baseline.getTime() - birth.getTime();
  return Math.round((diffTime / (1000 * 60 * 60 * 24 * 365.25)) * 100) / 100;
};

const getAgeLimits = (grade: string): { min: number; max: number } | null => {
  const limits: Record<string, { min: number; max: number }> = {
    LKG: { min: 3.5, max: 4.5 },
    UKG: { min: 4.5, max: 5.5 },
    "Class 1": { min: 5.5, max: 7.0 },
    "Class 2": { min: 6.5, max: 8.0 },
    "Class 3": { min: 7.5, max: 9.0 },
    "Class 4": { min: 8.5, max: 10.0 },
    "Class 5": { min: 9.5, max: 11.0 },
    "Class 6": { min: 10.5, max: 12.0 },
    "Class 7": { min: 11.5, max: 13.0 },
    "Class 8": { min: 12.5, max: 14.0 },
    "Class 9": { min: 13.5, max: 15.0 },
    "Class 10": { min: 14.5, max: 16.0 },
  };
  return limits[grade] || null;
};

const normalizeToken = (val: string) => val.toLowerCase().replace(/[\s-]+/g, "");

const formatDate = (isoString: string) => {
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export default function WebsiteAdmissions() {
  const [activeTab, setActiveTab] = useState<"admissions" | "memories">("admissions");
  const [admissions, setAdmissions] = useState<StudentAdmission[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<StudentAdmission | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Document preview
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState("");

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<StudentAdmission | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  // Gallery memories moderation
  const [pendingMemories, setPendingMemories] = useState<PendingMemory[]>([]);
  const [memLoading, setMemLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | null
    | { type: "admissionStatus"; student: StudentAdmission; status: "Approved" | "Re-upload Requested" }
    | { type: "admissionDelete" }
    | { type: "memory"; mem: PendingMemory; action: "approved" | "declined" | "delete" }
  >(null);

  useEffect(() => {
    const unsubscribe = subscribeToAdmissions((data) => {
      setAdmissions(data);
    });
    const unsubscribeSync = subscribeErpDataUpdated(["admissions", "seats", "students"], async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const res = await fetch(getBackendUrl("/api/admin/admissions"), {
          headers: authHeaders,
          cache: "no-store",
        });
        if (res.ok) {
          const fresh = await res.json();
          if (Array.isArray(fresh)) setAdmissions(fresh);
        }
      } catch {
        // Ignore live refresh failure
      }
    });
    return () => {
      unsubscribe();
      unsubscribeSync();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadMemories = async () => {
      try {
        const authHeaders = await getAdminAuthHeaders();
        const res = await fetch(getBackendUrl("/api/memories/pending"), {
          headers: authHeaders,
          cache: "no-store",
        });
        if (res.ok && active) {
          const data = await res.json();
          setPendingMemories(Array.isArray(data) ? data : []);
        }
      } catch {
        // Ignore background poll error
      }
    };
    loadMemories();
    const interval = setInterval(loadMemories, 4000);
    const unsubMem = subscribeErpDataUpdated(["memories", "admissions"], () => {
      loadMemories();
    });
    return () => {
      active = false;
      clearInterval(interval);
      unsubMem();
    };
  }, []);

  const trimmed = searchQuery.trim();
  const qLower = trimmed.toLowerCase();
  const qNorm = normalizeToken(trimmed);

  const filteredAdmissions = admissions
    .filter((stu) => {
      if (!trimmed) return true;
      const refCode = stu.referenceCode || stu.id || "";
      return (
        normalizeToken(refCode).includes(qNorm) ||
        normalizeToken(stu.id || "").includes(qNorm) ||
        (stu.studentName || "").toLowerCase().includes(qLower) ||
        (stu.guardianName || "").toLowerCase().includes(qLower) ||
        normalizeToken(stu.phone || "").includes(qNorm) ||
        (stu.grade || "").toLowerCase().includes(qLower)
      );
    })
    .sort((a, b) => {
      const tA = new Date(a.submissionDate).getTime();
      const tB = new Date(b.submissionDate).getTime();
      return sortOrder === "desc" ? tB - tA : tA - tB;
    });

  const freshSelected = selectedStudent
    ? admissions.find((s) => s.id === selectedStudent.id) || selectedStudent
    : null;

  const handleStatusUpdate = async (
    studentId: string,
    newStatus: "Approved" | "Re-upload Requested"
  ) => {
    setActionLoading(true);
    setErrorMsg("");
    try {
      await updateAdmissionStatus(studentId, newStatus);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to update admission status.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAdmission = async () => {
    if (!deleteTarget || deleteConfirmText !== deleteTarget.studentName) return;
    setActionLoading(true);
    setErrorMsg("");
    try {
      await deleteAdmissionApplication(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteConfirmText("");
      setSelectedStudent(null);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to delete admission.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleMemoryAction = async (
    id: string,
    action: "approved" | "declined" | "delete"
  ) => {
    setMemLoading(true);
    setErrorMsg("");
    try {
      const authHeaders = await getAdminAuthHeaders();
      const url = getBackendUrl(`/api/memories/${encodeURIComponent(id)}`);
      const res =
        action === "delete"
          ? await fetch(url, { method: "DELETE", headers: authHeaders })
          : await fetch(url, {
              method: "PUT",
              headers: { "Content-Type": "application/json", ...authHeaders },
              body: JSON.stringify({ status: action }),
            });
      if (!res.ok) {
        throw new Error(`Failed (${res.status})`);
      }
      setPendingMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to moderate memory.");
    } finally {
      setMemLoading(false);
    }
  };

  const handleViewDocument = (url: string, title: string) => {
    if (!url) return;
    setPreviewTitle(title);
    setPreviewUrl(url);
  };

  return (
    <WebsiteSubShell title="Website Admissions" subtitle="Applications & Memories">
      {/* Tab Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("admissions")}
          className={`py-2 rounded-xl text-xs font-bold transition-colors ${
            activeTab === "admissions"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Admissions ({admissions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("memories")}
          className={`py-2 rounded-xl text-xs font-bold transition-colors ${
            activeTab === "memories"
              ? "bg-[#244B3C] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Gallery Queue ({pendingMemories.length})
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {errorMsg}
        </div>
      )}

      {activeTab === "admissions" ? (
        <>
          {/* Search & Sort Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ref code, name, parent, class..."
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

          {/* Admissions Cards */}
          {filteredAdmissions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
              <FileText className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-xs font-medium">No admission applications match your search.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredAdmissions.map((student) => {
                const status = student.status || "Pending Review";
                const decimalAge = calculateDecimalAge(student.birthDate);
                const limits = getAgeLimits(student.grade);
                const isEligible =
                  decimalAge !== null && limits
                    ? decimalAge >= limits.min && decimalAge <= limits.max
                    : null;

                return (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => setSelectedStudent(student)}
                    className={`bg-white border rounded-2xl p-4 shadow-sm text-left flex items-center justify-between gap-3 active:scale-[0.99] transition-transform ${
                      student.stream === "IIT_FOUNDATION"
                        ? "border-amber-300 bg-[#FFFBF2]"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={student.photoUrl || "/assets/images/placeholder.jpg"}
                        alt={student.studentName}
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "/assets/images/placeholder.jpg";
                        }}
                        className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100"
                      />
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 truncate">
                          {student.studentName}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          <span className="font-mono font-bold text-[#1d4ed8] bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                            {student.referenceCode || student.id}
                          </span>
                          <span className="font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                            {student.grade}
                          </span>
                          {student.stream === "IIT_FOUNDATION" && (
                            <span className="font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded text-[10px]">
                              IIT Track
                            </span>
                          )}
                          {isEligible !== null && (
                            <span
                              className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                                isEligible
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700"
                              }`}
                            >
                              {isEligible ? "Eligible" : "Age Alert"}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatDate(student.submissionDate)} • {student.guardianName}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                        status === "Approved"
                          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : status === "Re-upload Requested"
                            ? "bg-rose-50 border-rose-200 text-rose-700"
                            : "bg-amber-50 border-amber-200 text-amber-700"
                      }`}
                    >
                      {status}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Gallery Memories Moderation */
        <div className="flex flex-col gap-3">
          {pendingMemories.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
              <Sparkles className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-xs font-medium">No pending gallery memories in the queue.</p>
            </div>
          ) : (
            pendingMemories.map((mem) => (
              <div
                key={mem.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-sm text-slate-900">{mem.name}</h4>
                    {mem.relationship && (
                      <span className="text-xs font-semibold text-amber-700">
                        {mem.relationship}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700">
                    Pending Review
                  </span>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed italic">
                  &ldquo;{mem.text}&rdquo;
                </p>

                {mem.image && (
                  <img
                    src={mem.image}
                    alt="Submitted memory"
                    className="w-full max-h-48 object-cover rounded-xl border border-slate-200"
                  />
                )}

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={memLoading}
                    onClick={() => setConfirmAction({ type: "memory", mem, action: "approved" })}
                    className="py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={memLoading}
                    onClick={() => setConfirmAction({ type: "memory", mem, action: "declined" })}
                    className="py-2 rounded-xl bg-amber-100 text-amber-800 text-xs font-bold disabled:opacity-50"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={memLoading}
                    onClick={() => setConfirmAction({ type: "memory", mem, action: "delete" })}
                    className="py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Applicant Details Modal (Light Theme) */}
      {freshSelected && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-[#FDF6EC]">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#244B3C]">
                  Applicant Profile
                </p>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  {freshSelected.studentName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                className="p-1.5 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              <div className="flex items-center gap-3.5">
                <img
                  src={freshSelected.photoUrl || "/assets/images/placeholder.jpg"}
                  alt={freshSelected.studentName}
                  onClick={() =>
                    handleViewDocument(freshSelected.photoUrl, "Student Photograph")
                  }
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/assets/images/placeholder.jpg";
                  }}
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200 cursor-pointer shrink-0"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-[#244B3C] text-white">
                      {freshSelected.grade}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-blue-50 text-[#1d4ed8] border border-blue-200">
                      {freshSelected.referenceCode || freshSelected.id}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-700">
                    Status: {freshSelected.status || "Pending Review"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#244B3C]" /> Guardian
                  </span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {freshSelected.guardianName || "—"}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#244B3C]" /> Phone
                  </span>
                  <a
                    href={`tel:${freshSelected.phone}`}
                    className="font-semibold text-[#1d4ed8] mt-0.5 block"
                  >
                    {freshSelected.phone || "—"}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#244B3C]" /> Date of Birth
                  </span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {freshSelected.birthDate || "Not Provided"}
                  </p>
                </div>
                {freshSelected.email && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#244B3C]" /> Email
                    </span>
                    <p className="font-semibold text-slate-900 mt-0.5 break-all">
                      {freshSelected.email}
                    </p>
                  </div>
                )}
              </div>

              {freshSelected.address && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <span className="text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#244B3C]" /> Address
                  </span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {freshSelected.address}
                  </p>
                </div>
              )}

              {/* Digital Document Vault */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Document Vault
                </h4>
                {[
                  { label: "Birth Certificate", url: freshSelected.birthCertificateUrl },
                  { label: "Aadhaar Card", url: freshSelected.aadhaarUrl },
                  { label: "Transfer Certificate", url: freshSelected.transferCertificateUrl },
                  { label: "Student Photograph", url: freshSelected.photoUrl },
                ].map((docItem) =>
                  docItem.url ? (
                    <button
                      key={docItem.label}
                      type="button"
                      onClick={() => handleViewDocument(docItem.url!, docItem.label)}
                      className="w-full p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#244B3C]" />
                        {docItem.label}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  ) : (
                    <div
                      key={docItem.label}
                      className="p-2.5 rounded-xl border border-dashed border-slate-200 text-[11px] text-slate-400 text-center"
                    >
                      No {docItem.label} uploaded
                    </div>
                  )
                )}
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={actionLoading || freshSelected.status === "Approved"}
                  onClick={() =>
                    setConfirmAction({
                      type: "admissionStatus",
                      student: freshSelected,
                      status: "Approved",
                    })
                  }
                  className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45"
                >
                  {actionLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>Approve Application</span>
                </button>

                <button
                  type="button"
                  disabled={
                    actionLoading || freshSelected.status === "Re-upload Requested"
                  }
                  onClick={() =>
                    setConfirmAction({
                      type: "admissionStatus",
                      student: freshSelected,
                      status: "Re-upload Requested",
                    })
                  }
                  className="w-full py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Request Document Re-upload</span>
                </button>

                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => {
                    setDeleteTarget(freshSelected);
                    setDeleteConfirmText("");
                  }}
                  className="w-full py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Application</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document Preview Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-serif font-bold text-sm text-slate-900">{previewTitle}</h3>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex-1 overflow-auto flex items-center justify-center bg-slate-50">
              {previewUrl.startsWith("data:application/pdf") || previewUrl.endsWith(".pdf") ? (
                <iframe
                  src={previewUrl}
                  title={previewTitle}
                  className="w-full h-[60vh] border-0 rounded-xl bg-white"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={previewTitle}
                  className="max-w-full max-h-[60vh] object-contain rounded-xl border border-slate-200"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif font-bold text-base text-slate-900">
                Confirm Deletion
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Type <strong className="text-slate-900">{deleteTarget.studentName}</strong> to permanently delete this admission request.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Enter student name exactly"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading || deleteConfirmText !== deleteTarget.studentName}
                onClick={() => setConfirmAction({ type: "admissionDelete" })}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-45"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <ErpConfirmModal
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === "admissionDelete"
            ? "Permanently Delete Application?"
            : confirmAction?.type === "admissionStatus"
              ? confirmAction.status === "Approved"
                ? "Approve Admission Application?"
                : "Request Document Re-upload?"
              : confirmAction?.type === "memory"
                ? confirmAction.action === "approved"
                  ? "Approve Gallery Memory?"
                  : confirmAction.action === "declined"
                    ? "Decline Gallery Memory?"
                    : "Delete Gallery Memory?"
                : "Confirm Action?"
        }
        description={
          confirmAction?.type === "admissionDelete"
            ? "This permanently deletes the admission application and cannot be undone."
            : confirmAction?.type === "admissionStatus"
              ? "This updates the application review status on the admission portal."
              : confirmAction?.type === "memory"
                ? confirmAction.action === "approved"
                  ? "This memory will be published to the school gallery."
                  : confirmAction.action === "declined"
                    ? "This memory will be hidden from the school gallery."
                    : "This permanently removes the submitted gallery memory."
                : ""
        }
        summary={
          confirmAction?.type === "admissionStatus"
            ? `${confirmAction.student.studentName} (${confirmAction.student.grade})`
            : confirmAction?.type === "admissionDelete" && deleteTarget
              ? `${deleteTarget.studentName} (${deleteTarget.grade})`
              : confirmAction?.type === "memory"
                ? `${confirmAction.mem.name}${confirmAction.mem.relationship ? ` • ${confirmAction.mem.relationship}` : ""}`
                : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone={
          confirmAction?.type === "admissionDelete" ||
          (confirmAction?.type === "memory" && confirmAction.action === "delete")
            ? "danger"
            : (confirmAction?.type === "admissionStatus" &&
                  confirmAction.status === "Re-upload Requested") ||
                (confirmAction?.type === "memory" && confirmAction.action === "declined")
              ? "warning"
              : "save"
        }
        isBusy={actionLoading || memLoading}
        onCancel={() => {
          if (!actionLoading && !memLoading) setConfirmAction(null);
        }}
        onConfirm={async () => {
          if (!confirmAction) return;
          if (confirmAction.type === "admissionStatus") {
            await handleStatusUpdate(confirmAction.student.id, confirmAction.status);
          } else if (confirmAction.type === "admissionDelete") {
            await handleDeleteAdmission();
          } else if (confirmAction.type === "memory") {
            await handleMemoryAction(confirmAction.mem.id, confirmAction.action);
          }
          setConfirmAction(null);
        }}
      />
    </WebsiteSubShell>
  );
}
