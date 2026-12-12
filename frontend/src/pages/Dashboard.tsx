import React, { useState, useEffect } from "react";
import { Search, Calendar, Phone, User, Mail, MapPin, X, FileText, ArrowUpDown, Cloud, CloudOff, ExternalLink, Check, RotateCcw, Trash2 } from "lucide-react";
import { subscribeToAdmissions, updateAdmissionStatus, deleteAdmissionApplication, isFirebaseConfigured, StudentAdmission, getBackendUrl, getAdminAuthHeaders, notifyAdminUnauthorized } from "@/lib/firebase";

const calculateDecimalAge = (birthDate: string): number | null => {
  if (!birthDate) return null;
  const birth = new Date(birthDate);
  if (isNaN(birth.getTime())) return null;
  const baseline = new Date("2026-06-01");
  const diffTime = baseline.getTime() - birth.getTime();
  const decimalAge = diffTime / (1000 * 60 * 60 * 24 * 365.25);
  return Math.round(decimalAge * 100) / 100; // Keep two decimal places
};

const getAgeLimits = (grade: string): { min: number; max: number } | null => {
  switch (grade) {
    case "LKG":
      return { min: 3.5, max: 4.5 };
    case "UKG":
      return { min: 4.5, max: 5.5 };
    case "Class 1":
      return { min: 5.5, max: 7.0 };
    case "Class 2":
      return { min: 6.5, max: 8.0 };
    case "Class 3":
      return { min: 7.5, max: 9.0 };
    case "Class 4":
      return { min: 8.5, max: 10.0 };
    case "Class 5":
      return { min: 9.5, max: 11.0 };
    case "Class 6":
      return { min: 10.5, max: 12.0 };
    case "Class 7":
      return { min: 11.5, max: 13.0 };
    case "Class 8":
      return { min: 12.5, max: 14.0 };
    case "Class 9":
      return { min: 13.5, max: 15.0 };
    case "Class 10":
      return { min: 14.5, max: 16.0 };
    default:
      return null;
  }
};

export function Dashboard() {
  const [admissions, setAdmissions] = useState<StudentAdmission[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<StudentAdmission | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [actionLoading, setActionLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>("");

  const [pendingMemories, setPendingMemories] = useState<any[]>([]);
  const [memActionLoading, setMemActionLoading] = useState(false);

  // Subscribe to real-time admissions changes (Firestore or LocalStorage fallback)
  useEffect(() => {
    const unsubscribe = subscribeToAdmissions((data) => {
      setAdmissions(data);
    });
    return () => unsubscribe();
  }, []);

  // Poll pending memories every 2 seconds for real-time updates
  useEffect(() => {
    const fetchPendingMemories = async () => {
      try {
        const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
        const authHeaders = await getAdminAuthHeaders();
        const response = await fetch(`${SERVER_BASE_URL}/api/memories/pending`, {
          headers: authHeaders
        });
        if (response.ok) {
          const data = await response.json();
          setPendingMemories(data);
        }
      } catch (error) {
        console.error("Failed to fetch pending memories:", error);
      }
    };

    fetchPendingMemories();
    const interval = setInterval(fetchPendingMemories, 2000);
    return () => clearInterval(interval);
  }, []);

  const handleApproveMemory = async (id: string) => {
    setMemActionLoading(true);
    try {
      const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(`${SERVER_BASE_URL}/api/memories/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ status: "approved" })
      });
      if (response.ok) {
        setPendingMemories(prev => prev.filter(m => m.id !== id));
      } else if (response.status === 401) {
        notifyAdminUnauthorized();
      }
    } catch (e) {
      console.error("Failed to approve memory:", e);
    } finally {
      setMemActionLoading(false);
    }
  };

  const handleDeclineMemory = async (id: string) => {
    setMemActionLoading(true);
    try {
      const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(`${SERVER_BASE_URL}/api/memories/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ status: "declined" })
      });
      if (response.ok) {
        setPendingMemories(prev => prev.filter(m => m.id !== id));
      } else if (response.status === 401) {
        notifyAdminUnauthorized();
      }
    } catch (e) {
      console.error("Failed to decline memory:", e);
    } finally {
      setMemActionLoading(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (!window.confirm("Are you sure you want to permanently delete this memory request?")) return;
    setMemActionLoading(true);
    try {
      const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
      const authHeaders = await getAdminAuthHeaders();
      const response = await fetch(`${SERVER_BASE_URL}/api/memories/${id}`, {
        method: "DELETE",
        headers: authHeaders
      });
      if (response.ok) {
        setPendingMemories(prev => prev.filter(m => m.id !== id));
      } else if (response.status === 401) {
        notifyAdminUnauthorized();
      }
    } catch (e) {
      console.error("Failed to delete memory:", e);
    } finally {
      setMemActionLoading(false);
    }
  };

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

  // Filter & Sort list of admissions
  const normalizeSearchToken = (value: string) =>
    value.toLowerCase().replace(/[\s-]+/g, "");

  const trimmedQuery = searchQuery.trim();
  const queryLower = trimmedQuery.toLowerCase();
  const queryNormalized = normalizeSearchToken(trimmedQuery);

  const filteredStudents = admissions.filter((student) => {
    if (!trimmedQuery) return true;
    const refCode = student.referenceCode || student.id || "";
    return (
      normalizeSearchToken(refCode).includes(queryNormalized) ||
      normalizeSearchToken(student.id || "").includes(queryNormalized) ||
      (student.studentName || "").toLowerCase().includes(queryLower) ||
      (student.guardianName || "").toLowerCase().includes(queryLower) ||
      normalizeSearchToken(student.phone || "").includes(queryNormalized) ||
      (student.grade || "").toLowerCase().includes(queryLower)
    );
  }).sort((a, b) => {
    const timeA = new Date(a.submissionDate).getTime();
    const timeB = new Date(b.submissionDate).getTime();
    return sortOrder === "desc" ? timeB - timeA : timeA - timeB;
  });

  // Find fresh state of the selected student from list
  const freshSelectedStudent = selectedStudent
    ? admissions.find(s => s.id === selectedStudent.id) || selectedStudent
    : null;

  const handleUpdateStatus = async (studentId: string, newStatus: "Approved" | "Re-upload Requested") => {
    setActionLoading(true);
    try {
      await updateAdmissionStatus(studentId, newStatus);
    } catch (error) {
      console.error("Failed to update status:", error);
    } finally {
      setActionLoading(false);
    }
  };

  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteTargetName, setDeleteTargetName] = useState<string>("");
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [deleteChecked, setDeleteChecked] = useState(false);

  const triggerDeleteConfirm = (studentId: string, studentName: string) => {
    setDeleteTargetId(studentId);
    setDeleteTargetName(studentName);
    setDeleteConfirmationText("");
    setDeleteChecked(false);
  };

  const handleOpenDocument = (url: string, title: string) => {
    if (!url) return;
    
    // Check if it's a PDF
    const isPdf = url.startsWith("data:application/pdf") || url.endsWith(".pdf");
    
    if (isPdf) {
      try {
        window.open(url, '_system');
      } catch (e) {
        console.error("Failed to open via _system target", e);
        window.open(url, '_blank');
      }
      setPreviewTitle(title);
      setPreviewUrl(url);
    } else {
      // It's an image: open in our preview modal
      setPreviewTitle(title);
      setPreviewUrl(url);
    }
  };

  return (
    <div className="h-full flex flex-col gap-6">
      {/* Page Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 text-left">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-white tracking-tight">Admissions Dashboard</h2>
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
          <p className="text-slate-400 text-sm">Monitor and review incoming student registration requests.</p>
        </div>

        <div className="flex items-center gap-2">
          {/* Sort Button */}
          <button
            onClick={() => setSortOrder(sortOrder === "desc" ? "asc" : "desc")}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 rounded-xl text-sm transition-colors"
          >
            <ArrowUpDown className="w-4 h-4" />
            <span>Sort: {sortOrder === "desc" ? "Newest" : "Oldest"}</span>
          </button>
        </div>
      </div>

      {/* Main Split Interface */}
      <div className="flex-grow flex gap-6 min-h-[550px]">
        {/* Screen 1: Live Admissions List */}
        <section className="flex-1 bg-slate-900/40 border border-slate-800/80 rounded-2xl p-4 flex flex-col gap-4 overflow-hidden min-w-[320px]">
          {/* Search bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by ref code, student, parent, phone, or class..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-850 hover:border-slate-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-sm text-slate-100 placeholder-slate-500 outline-none transition-all"
            />
          </div>

          {/* Scrollable list */}
          <div className="flex-grow overflow-y-auto pr-1 flex flex-col gap-2">
            {filteredStudents.length > 0 ? (
              filteredStudents.map((student) => {
                const isSelected = freshSelectedStudent?.id === student.id;
                const status = student.status || "Pending Review";
                
                return (
                  <div
                    key={student.id}
                    onClick={() => setSelectedStudent(student)}
                    className={`p-4 rounded-xl cursor-pointer border transition-all duration-200 flex items-center justify-between gap-4 ${
                      student.stream === "IIT_FOUNDATION"
                        ? isSelected
                          ? "bg-amber-500/15 border-amber-500 shadow-lg shadow-amber-500/10 border-2"
                          : "bg-amber-950/15 border-amber-600/80 hover:border-amber-500 border-2"
                        : isSelected
                        ? "bg-amber-500/10 border-amber-500/50 shadow-md shadow-amber-500/5"
                        : "bg-slate-950/40 border-slate-900 hover:border-slate-800 hover:bg-slate-900/20"
                    }`}
                  >
                    <div className="flex items-center gap-3 text-left">
                      {/* Circle Thumbnail */}
                      <img
                        src={student.photoUrl}
                        alt={student.studentName}
                        className="w-10 h-10 rounded-full object-cover border border-slate-800"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "/assets/images/placeholder.jpg";
                        }}
                      />
                      <div>
                        <h4 className="font-semibold text-slate-100 text-sm sm:text-base">
                          {student.studentName}
                        </h4>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-400">
                          <span className="px-1.5 py-0.5 bg-slate-900 rounded border border-slate-800 text-amber-400 font-mono font-semibold text-[11px]">
                            {student.referenceCode || student.id}
                          </span>
                          <span className="px-1.5 py-0.5 bg-slate-900 rounded border border-slate-800 text-slate-300 font-medium">
                            {student.grade}
                          </span>
                          {student.stream === "IIT_FOUNDATION" && (
                            <span className="px-2 py-0.5 bg-amber-500 text-slate-950 rounded text-[9px] font-extrabold uppercase tracking-wide shadow border border-amber-600">
                              PREMIUM IIT TRACK
                            </span>
                          )}
                          {(() => {
                            const decimalAge = calculateDecimalAge(student.birthDate);
                            const limits = getAgeLimits(student.grade);
                            if (decimalAge === null || !limits) return null;
                            const isEligible = decimalAge >= limits.min && decimalAge <= limits.max;
                            return (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                isEligible 
                                  ? "bg-emerald-950/40 border-emerald-900/30 text-emerald-400" 
                                  : "bg-rose-950/40 border-rose-900/30 text-rose-400"
                              }`}>
                                {isEligible ? "Eligible" : "Age Alert"}
                              </span>
                            );
                          })()}
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-500" />
                            {formatDate(student.submissionDate)}
                          </span>
                        </div>
                      </div>
                    </div>
                    {/* Status pill right indicator */}
                    <div className="shrink-0">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        status === "Approved" ? "bg-emerald-950/45 border-emerald-900/50 text-emerald-400" :
                        status === "Re-upload Requested" ? "bg-rose-950/45 border-rose-900/50 text-rose-450" :
                        "bg-amber-950/45 border-amber-900/50 text-amber-400"
                      }`}>
                        {status}
                      </span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex-grow flex flex-col items-center justify-center text-slate-500 p-8">
                <FileText className="w-10 h-10 mb-2 opacity-30" />
                <p className="text-sm">No admissions found matching your criteria.</p>
              </div>
            )}
          </div>
        </section>

        {/* Screen 2: Student Detailed View (Desktop/Tablet Panel) */}
        <section className="hidden lg:flex w-96 xl:w-[450px] bg-slate-900/40 border border-slate-800/80 rounded-2xl overflow-hidden shrink-0 flex-col">
          {freshSelectedStudent ? (
            <StudentDetails 
              student={freshSelectedStudent} 
              onClose={() => setSelectedStudent(null)} 
              onStatusUpdate={handleUpdateStatus}
              onDelete={triggerDeleteConfirm}
              onViewDocument={handleOpenDocument}
              actionLoading={actionLoading}
            />
          ) : (
            <div className="flex-grow flex flex-col items-center justify-center text-slate-500 p-8">
              <User className="w-12 h-12 mb-3 opacity-30 animate-pulse text-amber-500" />
              <h3 className="font-semibold text-slate-300 mb-1">Select an Applicant</h3>
              <p className="text-xs text-center text-slate-400 max-w-xs">
                Click on a student's card in the admissions list to load their registration form details, document vault links, and application status tools.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Screen 2: Mobile Overlay Panel (Slide-up Drawer) */}
      {freshSelectedStudent && (
        <div className="lg:hidden fixed inset-0 z-[60] flex flex-col justify-end bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border-t border-slate-850 rounded-t-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-300">
            {/* Header bar for drawer */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-850">
              <span className="text-xs uppercase font-bold tracking-widest text-amber-500">Student Profile</span>
              <button
                onClick={() => setSelectedStudent(null)}
                className="p-1.5 bg-slate-950/50 hover:bg-slate-950 rounded-full text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content for drawer */}
            <div className="overflow-y-auto flex-grow p-6">
              <StudentDetails 
                student={freshSelectedStudent} 
                onClose={() => setSelectedStudent(null)} 
                onStatusUpdate={handleUpdateStatus}
                onDelete={triggerDeleteConfirm}
                onViewDocument={handleOpenDocument}
                actionLoading={actionLoading}
                isMobile 
              />
            </div>
          </div>
        </div>
      )}

      {/* 3. Document Preview Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/30">
              <h3 className="font-bold text-white text-base tracking-tight">{previewTitle}</h3>
              <button
                onClick={() => setPreviewUrl(null)}
                className="p-1.5 bg-slate-950/50 hover:bg-slate-950 rounded-full text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Document Content */}
            <div className="flex-grow overflow-auto p-6 flex items-center justify-center min-h-[300px] bg-slate-950/10">
              {previewUrl.startsWith("data:application/pdf") || previewUrl.endsWith(".pdf") ? (
                <iframe
                  src={previewUrl}
                  title={previewTitle}
                  className="w-full h-[65vh] border-0 rounded-lg bg-white"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={previewTitle}
                  className="max-w-full max-h-[65vh] object-contain rounded-lg shadow-lg border border-slate-800"
                />
              )}
            </div>

            {/* Footer / Controls */}
            <div className="px-6 py-4 border-t border-slate-800 bg-slate-950/30 flex justify-end gap-3">
              <a
                href={previewUrl}
                download={previewTitle.replace(/\s+/g, "_") + (previewUrl.startsWith("data:application/pdf") ? ".pdf" : ".jpg")}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-sm transition-colors flex items-center gap-1.5 shadow"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open Direct / Download</span>
              </a>
              <button
                onClick={() => setPreviewUrl(null)}
                className="px-4 py-2 bg-slate-850 hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-sm transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 4. Custom Deletion Confirmation Modal */}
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
              <p className="text-sm text-slate-300">
                Are you sure you want to permanently delete the admission application for <strong className="text-white">{deleteTargetName}</strong>? This action cannot be undone.
              </p>

              {/* Explicit Acknowledgment Checkbox */}
              <label className="flex items-start gap-3 cursor-pointer group bg-slate-950/35 p-3 rounded-xl border border-slate-850 hover:border-slate-800 transition-colors">
                <input
                  type="checkbox"
                  checked={deleteChecked}
                  onChange={(e) => setDeleteChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-800 bg-slate-950 text-rose-500 focus:ring-rose-500 focus:ring-offset-slate-900"
                />
                <span className="text-xs text-slate-400 group-hover:text-slate-300 transition-colors">
                  I explicitly acknowledge that this action will permanently delete all records and document references for this student.
                </span>
              </label>

              {/* Explicit Verification Input */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-slate-400">
                  Type the student's name <code className="text-amber-400 font-mono font-bold bg-slate-950 px-1 py-0.5 rounded">{deleteTargetName}</code> to confirm:
                </span>
                <input
                  type="text"
                  value={deleteConfirmationText}
                  onChange={(e) => setDeleteConfirmationText(e.target.value)}
                  placeholder="Enter student name exactly"
                  className="w-full px-3.5 py-2 bg-slate-950 border border-slate-850 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 rounded-xl text-sm text-slate-100 placeholder-slate-600 outline-none transition-all"
                />
              </div>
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
                onClick={async () => {
                  if (!deleteChecked || deleteConfirmationText !== deleteTargetName) return;
                  setActionLoading(true);
                  try {
                    await deleteAdmissionApplication(deleteTargetId);
                    setSelectedStudent(null);
                    setDeleteTargetId(null);
                  } catch (error) {
                    console.error("Failed to delete admission:", error);
                    alert("Failed to delete application.");
                  } finally {
                    setActionLoading(false);
                  }
                }}
                disabled={actionLoading || !deleteChecked || deleteConfirmationText !== deleteTargetName}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:hover:bg-rose-600 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all shadow flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Memory Moderation Queue Layer */}
      <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6 flex flex-col gap-4 text-left mt-6">
        <div className="flex flex-col gap-1">
          <h3 className="text-xl font-bold text-white tracking-tight">Memory Moderation Queue</h3>
          <p className="text-slate-400 text-sm font-light">Review, approve, decline, or delete memory sharing requests submitted by website visitors.</p>
        </div>

        {pendingMemories.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {pendingMemories.map((submission) => (
              <div key={submission.id} className="bg-slate-950/60 border border-slate-850 hover:border-slate-800 rounded-2xl p-5 flex flex-col gap-4 shadow-xl transition-all duration-200">
                {/* User Details */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-slate-100 text-base">{submission.name}</h4>
                    {submission.relationship && (
                      <span className="text-xs text-amber-500 font-medium">{submission.relationship}</span>
                    )}
                  </div>
                  <span className="text-[10px] bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-slate-400 font-medium">
                    Pending Review
                  </span>
                </div>

                {/* Text Content */}
                <p className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap flex-grow italic font-light">
                  "{submission.text}"
                </p>

                {/* Image Container */}
                {submission.image && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-850 bg-slate-900 aspect-video max-h-48 flex items-center justify-center">
                    <img 
                      src={submission.image} 
                      alt="Uploaded Memory" 
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = "/assets/images/placeholder.jpg";
                      }}
                    />
                  </div>
                )}

                {/* Moderation Buttons */}
                <div className="grid grid-cols-3 gap-2 mt-2">
                  {/* Option 1: Approve */}
                  <button
                    onClick={() => handleApproveMemory(submission.id)}
                    disabled={memActionLoading}
                    className="py-2 px-1 bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-md shadow-emerald-500/5 disabled:opacity-40"
                  >
                    <span>Approve</span>
                  </button>

                  {/* Option 2: Decline */}
                  <button
                    onClick={() => handleDeclineMemory(submission.id)}
                    disabled={memActionLoading}
                    className="py-2 px-1 bg-slate-800 hover:bg-slate-750 active:scale-95 text-amber-500 border border-slate-700/50 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40"
                  >
                    <span>Decline</span>
                  </button>

                  {/* Option 3: Delete */}
                  <button
                    onClick={() => handleDeleteMemory(submission.id)}
                    disabled={memActionLoading}
                    className="py-2 px-1 bg-rose-950/40 hover:bg-rose-950/70 active:scale-95 text-rose-400 border border-rose-900/50 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40"
                  >
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-12 text-slate-500 bg-slate-950/20 border border-slate-900/40 border-dashed rounded-xl">
            <p className="text-sm">No pending memory requests in the queue.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// StudentDetails Subcomponent
interface DetailsProps {
  student: StudentAdmission;
  onClose: () => void;
  onStatusUpdate: (id: string, newStatus: "Approved" | "Re-upload Requested") => Promise<void>;
  onDelete: (id: string, name: string) => void;
  onViewDocument: (url: string, title: string) => void;
  actionLoading: boolean;
  isMobile?: boolean;
}

function StudentDetails({ student, onClose, onStatusUpdate, onDelete, onViewDocument, actionLoading, isMobile = false }: DetailsProps) {
  const status = student.status || "Pending Review";
  
  const decimalAge = calculateDecimalAge(student.birthDate);
  const limits = getAgeLimits(student.grade);
  let isEligible = true;
  if (decimalAge !== null && limits) {
    isEligible = decimalAge >= limits.min && decimalAge <= limits.max;
  }

  return (
    <div className="flex flex-col h-full gap-6">
      {/* Top action header for desktop */}
      {!isMobile && (
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-900 bg-slate-950/40">
          <span className="text-xs uppercase font-bold tracking-widest text-amber-500">Student Profile</span>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Profile Details Container */}
      <div className={`flex flex-col gap-6 overflow-y-auto pb-24 ${!isMobile ? "p-5 pt-0" : ""}`}>
        
        {/* Cloud Registration Image Render */}
        <div className="relative group rounded-2xl overflow-hidden border border-slate-800 aspect-[4/3] bg-slate-950 shadow-inner">
          <img
            src={student.photoUrl}
            alt={student.studentName}
            className="w-full h-full object-cover cursor-pointer"
            onClick={() => onViewDocument(student.photoUrl, "Student Photograph")}
            onError={(e) => {
              (e.target as HTMLImageElement).src = "/assets/images/placeholder.jpg";
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent opacity-80" />
          <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between">
            <span className="px-2.5 py-1 bg-amber-500 text-slate-950 font-bold rounded-lg text-xs uppercase tracking-wider shadow">
              {student.grade}
            </span>
            <span className={`px-2.5 py-1 font-bold rounded-lg text-xs uppercase tracking-wider shadow border ${
              status === "Approved" ? "bg-emerald-500 border-emerald-600 text-slate-950" :
              status === "Re-upload Requested" ? "bg-rose-500 border-rose-600 text-slate-950" :
              "bg-amber-500 border-amber-600 text-slate-950"
            }`}>
              {status}
            </span>
          </div>
        </div>

        {/* Detailed Fields */}
        <div className="flex flex-col gap-4 text-left">
          <div>
            <h3 className="text-xl font-bold text-white">{student.studentName}</h3>
            <p className="text-xs text-amber-400 font-mono font-semibold mt-0.5">
              Ref Code: {student.referenceCode || student.id}
            </p>
          </div>

          <div className="border-t border-slate-900 my-1"></div>

          {/* Profile fields */}
          <div className="grid grid-cols-1 gap-3 text-sm">
            <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-amber-500" /> Guardian / Parent Name
              </span>
              <span className="font-semibold text-slate-200">{student.guardianName}</span>
            </div>

            <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-amber-500" /> Guardian Phone
              </span>
              <span className="font-semibold text-slate-200">{student.phone}</span>
            </div>

            <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1.5">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-500" /> Date of Birth & Eligibility
              </span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">{student.birthDate || "Not Provided"}</span>
                {decimalAge !== null && limits && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                    isEligible 
                      ? "bg-emerald-950/45 border-emerald-900/50 text-emerald-450" 
                      : "bg-rose-950/45 border-rose-900/50 text-rose-450 animate-pulse"
                  }`}>
                    {isEligible ? `Eligible (${decimalAge} yrs)` : `Age Alert (${decimalAge} yrs)`}
                  </span>
                )}
              </div>
            </div>

            {student.stream && student.stream === "IIT_FOUNDATION" && (
              <div className="bg-amber-950/20 p-3 rounded-xl border border-amber-900/30 flex flex-col gap-1">
                <span className="text-xs text-amber-500 flex items-center gap-1.5 font-bold">
                  🏆 Academic Stream & Fee
                </span>
                <span className="font-semibold text-amber-200 text-xs">PREMIUM IIT FOUNDATION WING</span>
                {student.fee && (
                  <span className="text-slate-300 text-[11px] font-mono mt-0.5">Enrolled Tuition Fee: {student.fee}</span>
                )}
              </div>
            )}

            {student.email && (
              <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
                <span className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-500" /> Email Address
                </span>
                <span className="font-semibold text-slate-200 break-all">{student.email}</span>
              </div>
            )}

            {student.address && (
              <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
                <span className="text-xs text-slate-500 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-500" /> Residential Address
                </span>
                <span className="font-semibold text-slate-350 leading-relaxed">{student.address}</span>
              </div>
            )}

            <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-900/50 flex flex-col gap-1">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-500" /> Submission Date
              </span>
              <span className="font-semibold text-slate-300">
                {new Date(student.submissionDate).toLocaleString("en-IN")}
              </span>
            </div>
          </div>

          <div className="border-t border-slate-900 my-2"></div>

          {/* DIGITAL VAULT DOCUMENT LIST */}
          <div className="flex flex-col gap-3">
            <h4 className="text-xs uppercase font-bold tracking-wider text-slate-400">Digital Document Vault</h4>
            
            {/* 1. Birth Certificate Card */}
            {student.birthCertificateUrl ? (
              <div
                onClick={() => onViewDocument(student.birthCertificateUrl!, "Birth Certificate")}
                className="bg-slate-950 hover:bg-slate-900 border border-slate-850 p-3 rounded-xl flex items-center justify-between group transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-500" />
                  <div className="text-left">
                    <span className="text-xs font-semibold text-slate-350 block">Birth Certificate</span>
                    <span className="text-[10px] text-slate-500 block">View PDF/Image</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-550 group-hover:text-amber-500 transition-colors" />
              </div>
            ) : (
              <div className="bg-slate-950/30 border border-slate-900 border-dashed p-3 rounded-xl text-center text-xs text-slate-500">
                No Birth Certificate uploaded
              </div>
            )}

            {/* 2. Aadhaar Card Card */}
            {student.aadhaarUrl ? (
              <div
                onClick={() => onViewDocument(student.aadhaarUrl!, "Aadhaar Card")}
                className="bg-slate-950 hover:bg-slate-900 border border-slate-850 p-3 rounded-xl flex items-center justify-between group transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-500" />
                  <div className="text-left">
                    <span className="text-xs font-semibold text-slate-350 block">Aadhaar Card</span>
                    <span className="text-[10px] text-slate-500 block">View PDF/Image</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-550 group-hover:text-amber-500 transition-colors" />
              </div>
            ) : (
              <div className="bg-slate-950/30 border border-slate-900 border-dashed p-3 rounded-xl text-center text-xs text-slate-500">
                No Aadhaar Card uploaded
              </div>
            )}

            {/* 3. Transfer Certificate Card */}
            {student.transferCertificateUrl ? (
              <div
                onClick={() => onViewDocument(student.transferCertificateUrl!, "Transfer Certificate (TC)")}
                className="bg-slate-950 hover:bg-slate-900 border border-slate-850 p-3 rounded-xl flex items-center justify-between group transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-500" />
                  <div className="text-left">
                    <span className="text-xs font-semibold text-slate-350 block">Transfer Certificate (TC)</span>
                    <span className="text-[10px] text-slate-500 block">View PDF/Image</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-550 group-hover:text-amber-500 transition-colors" />
              </div>
            ) : (
              <div className="bg-slate-950/30 border border-slate-900 border-dashed p-3 rounded-xl text-center text-xs text-slate-500">
                No Transfer Certificate uploaded
              </div>
            )}

            {/* 4. Student Photograph Card */}
            {student.photoUrl && (
              <div
                onClick={() => onViewDocument(student.photoUrl, "Student Photograph")}
                className="bg-slate-950 hover:bg-slate-900 border border-slate-850 p-3 rounded-xl flex items-center justify-between group transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-500" />
                  <div className="text-left">
                    <span className="text-xs font-semibold text-slate-350 block">Student Photograph</span>
                    <span className="text-[10px] text-slate-550 block">View JPG/PNG</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-550 group-hover:text-amber-500 transition-colors" />
              </div>
            )}
          </div>

          <div className="border-t border-slate-900 my-2"></div>

          {/* ACTION BUTTON TRIGGER BAR */}
          <div className="flex flex-col gap-2">
            <button
              onClick={() => onStatusUpdate(student.id, "Approved")}
              disabled={actionLoading || status === "Approved"}
              className={`w-full py-3 bg-emerald-500 text-slate-950 font-bold rounded-xl flex items-center justify-center gap-2 shadow-md shadow-emerald-500/10 transition-all ${
                actionLoading || status === "Approved"
                  ? "opacity-40 cursor-not-allowed"
                  : "hover:bg-emerald-400 hover:-translate-y-0.5 active:translate-y-0"
              }`}
            >
              <Check className="w-4 h-4" />
              <span>Approve Application</span>
            </button>

            <button
              onClick={() => onStatusUpdate(student.id, "Re-upload Requested")}
              disabled={actionLoading || status === "Re-upload Requested"}
              className={`w-full py-3 bg-slate-800 hover:bg-slate-700 text-amber-500 border border-slate-700/50 font-bold rounded-xl flex items-center justify-center gap-2 transition-all ${
                actionLoading || status === "Re-upload Requested"
                  ? "opacity-40 cursor-not-allowed"
                  : "hover:-translate-y-0.5 active:translate-y-0"
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>Request Document Re-upload</span>
            </button>

            <button
              onClick={() => onDelete(student.id, student.studentName)}
              disabled={actionLoading}
              className={`w-full py-3 bg-rose-950/40 hover:bg-rose-950/70 text-rose-450 border border-rose-900/50 font-bold rounded-xl flex items-center justify-center gap-2 transition-all ${
                actionLoading
                  ? "opacity-40 cursor-not-allowed"
                  : "hover:-translate-y-0.5 active:translate-y-0"
              }`}
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete Application</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
