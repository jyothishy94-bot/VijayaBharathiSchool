import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpConfirmModal, ErpConfirmTone } from "@/components/ErpConfirmModal";
import { ErpSelect } from "@/components/ErpSelect";
import { useToast } from "@/hooks/use-toast";
import {
  ErpTeacher,
  ErpUser,
  createErpTeacher,
  deleteErpTeacher,
  fetchErpTeachers,
  getStoredErpToken,
  getStoredErpUser,
  subscribeErpDataUpdated,
  updateErpTeacher,
} from "@/lib/erpApi";
import { VALID_CLASSES } from "@/lib/firebase";

const SECTIONS = ["A", "B", "C", "D"] as const;

function formatTeacherScopeLabel(assignedGrade?: string, assignedSection?: string): string {
  const g = String(assignedGrade || "").trim();
  const s = String(assignedSection || "").trim().toUpperCase();
  if (!g || !s) return "Scope Required";
  const gLabel = g.toUpperCase() === "ALL" ? "All Classes" : g;
  const sLabel = s === "ALL" ? "All Sections" : `Sec ${s}`;
  return `${gLabel} • ${sLabel}`;
}

interface TeacherFormState {
  username: string;
  password: string;
  name: string;
  title: string;
  assignedGrade: string;
  assignedSection: string;
  status: "Active" | "Inactive";
}

const EMPTY_FORM: TeacherFormState = {
  username: "",
  password: "",
  name: "",
  title: "Class Teacher",
  assignedGrade: "Class 9",
  assignedSection: "A",
  status: "Active",
};

export default function ErpTeachers() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const [teachers, setTeachers] = useState<ErpTeacher[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Password reveal & copy state per username
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [copiedUsername, setCopiedUsername] = useState<string>("");

  // Create / Edit modal state
  const [showModal, setShowModal] = useState(false);
  const [editingUsername, setEditingUsername] = useState<string | null>(null);
  const [form, setForm] = useState<TeacherFormState>(EMPTY_FORM);
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [busyUsername, setBusyUsername] = useState<string>("");
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    summary?: string;
    confirmLabel: string;
    tone: ErpConfirmTone;
    action: () => Promise<void>;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role !== "principal") {
      setLocation("/home");
    }
  }, [user, setLocation]);

  const loadTeachers = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const list = await fetchErpTeachers();
      setTeachers(list);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load teacher accounts."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user && user.role === "principal") {
      loadTeachers();
    }
  }, [user, loadTeachers]);

  useEffect(() => {
    if (!user || user.role !== "principal") return;
    return subscribeErpDataUpdated(["teachers"], () => {
      loadTeachers();
    });
  }, [user, loadTeachers]);

  if (!user || user.role !== "principal") return null;

  const openCreateModal = () => {
    setEditingUsername(null);
    setForm(EMPTY_FORM);
    setShowModalPassword(true);
    setModalError("");
    setShowModal(true);
  };

  const openEditModal = (t: ErpTeacher) => {
    setEditingUsername(t.username);
    setForm({
      username: t.username,
      password: "",
      name: t.name,
      title: t.title || "Class Teacher",
      assignedGrade: t.assignedGrade || "",
      assignedSection: t.assignedSection || "",
      status: t.status === "Inactive" ? "Inactive" : "Active",
    });
    setShowModalPassword(false);
    setModalError("");
    setShowModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError("");

    const cleanName = form.name.trim();
    const cleanUsername = form.username.trim().toLowerCase();
    const cleanPassword = form.password.trim();
    const cleanGrade = form.assignedGrade.trim();
    const cleanSection = form.assignedSection.trim().toUpperCase();

    if (!cleanName) {
      setModalError("Teacher Full Name is required.");
      return;
    }

    if (!cleanGrade) {
      setModalError("Assigned Class is required.");
      return;
    }

    if (!cleanSection) {
      setModalError("Assigned Section is required.");
      return;
    }

    if (!editingUsername) {
      if (!cleanUsername) {
        setModalError("Login ID is required.");
        return;
      }
      if (!cleanPassword) {
        setModalError("Password is required for a new teacher login.");
        return;
      }
    }

    const scopeLabel = formatTeacherScopeLabel(cleanGrade, cleanSection);
    const isPasswordReset = Boolean(editingUsername && cleanPassword);

    setConfirmState({
      title: editingUsername
        ? isPasswordReset
          ? "Confirm Update & Password Reset"
          : "Confirm Save Teacher Changes"
        : "Confirm Create Teacher Login",
      description: editingUsername
        ? isPasswordReset
          ? "Save updated teacher details and reset their login password?"
          : "Save changes to this teacher login account?"
        : "Create this new teacher login account?",
      summary: `${cleanName} (@${editingUsername || cleanUsername})\nScope: ${scopeLabel}\nStatus: ${form.status}${isPasswordReset ? "\nPassword: Will be reset" : ""}`,
      confirmLabel: editingUsername ? "Save Changes" : "Create Login",
      tone: "save",
      action: async () => {
        setIsSaving(true);
        try {
          if (editingUsername) {
            const updated = await updateErpTeacher(editingUsername, {
              name: cleanName,
              title: form.title.trim() || "Class Teacher",
              assignedGrade: cleanGrade,
              assignedSection: cleanSection,
              status: form.status,
              ...(cleanPassword ? { password: cleanPassword } : {}),
            });
            toast({
              title: "Teacher Account Updated",
              description: cleanPassword
                ? `${updated.name} (@${updated.username}) details & password updated.`
                : `${updated.name} (@${updated.username}) details updated.`,
            });
          } else {
            const created = await createErpTeacher({
              username: cleanUsername,
              password: cleanPassword,
              name: cleanName,
              title: form.title.trim() || "Class Teacher",
              assignedGrade: cleanGrade,
              assignedSection: cleanSection,
              status: form.status,
            });
            toast({
              title: "Teacher Login Created",
              description: `${created.name} can now log in with ID "${created.username}".`,
            });
          }
          setShowModal(false);
          await loadTeachers();
        } catch (err) {
          setModalError(
            err instanceof Error ? err.message : "Failed to save teacher login."
          );
        } finally {
          setIsSaving(false);
        }
      },
    });
  };

  const handleToggleStatus = (t: ErpTeacher) => {
    const nextStatus = t.status === "Inactive" ? "Active" : "Inactive";
    const isActivating = nextStatus === "Active";
    setConfirmState({
      title: isActivating ? "Activate Teacher Account" : "Deactivate Teacher Account",
      description: isActivating
        ? `Allow ${t.name} (@${t.username}) to sign in and access their assigned scope again?`
        : `Immediately block ${t.name} (@${t.username}) from signing in or saving changes? Previously saved school records remain safe.`,
      summary: `${t.name} (@${t.username})\nScope: ${formatTeacherScopeLabel(t.assignedGrade, t.assignedSection)}\nNew Status: ${nextStatus}`,
      confirmLabel: isActivating ? "Activate" : "Deactivate",
      tone: isActivating ? "save" : "warning",
      action: async () => {
        setBusyUsername(t.username);
        try {
          await updateErpTeacher(t.username, { status: nextStatus });
          toast({
            title: `Account ${nextStatus}`,
            description: `${t.name} (@${t.username}) is now ${nextStatus}.`,
          });
          await loadTeachers();
        } catch (err) {
          toast({
            title: "Status Update Failed",
            description:
              err instanceof Error ? err.message : "Could not update teacher status.",
            variant: "destructive",
          });
        } finally {
          setBusyUsername("");
        }
      },
    });
  };

  const handleDelete = (t: ErpTeacher) => {
    setConfirmState({
      title: "Delete Teacher Login",
      description: `Permanently delete teacher login "${t.username}" (${t.name})? This cannot be undone.`,
      summary: `${t.name} (@${t.username})\nScope: ${formatTeacherScopeLabel(t.assignedGrade, t.assignedSection)}`,
      confirmLabel: "Delete",
      tone: "danger",
      action: async () => {
        setBusyUsername(t.username);
        try {
          await deleteErpTeacher(t.username);
          toast({
            title: "Teacher Login Deleted",
            description: `Removed login "${t.username}" (${t.name}).`,
          });
          await loadTeachers();
        } catch (err) {
          toast({
            title: "Delete Failed",
            description:
              err instanceof Error ? err.message : "Could not delete teacher login.",
            variant: "destructive",
          });
        } finally {
          setBusyUsername("");
        }
      },
    });
  };

  const handleCopyCredentials = async (t: ErpTeacher) => {
    const text = `VBHS ERP Teacher Login\nStaff ID: ${t.username}\nPassword: ${t.password}`;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        setCopiedUsername(t.username);
        setTimeout(() => setCopiedUsername(""), 2000);
        toast({
          title: "Credentials Copied",
          description: `Copied Staff ID & Password for ${t.name}.`,
        });
        return;
      }
    } catch {
      // Fallback below
    }
    toast({
      title: `ID: ${t.username}`,
      description: `Password: ${t.password}`,
    });
  };

  return (
    <ErpLayout user={user} title="Teacher Logins" showBack>
      {/* Principal-Only Notice Banner */}
      <div className="bg-[#FDF6EC] border border-amber-200 rounded-2xl p-3.5 flex items-start gap-3 shadow-sm">
        <div className="w-9 h-9 rounded-full bg-[#244B3C] text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-[#244B3C]">
            Principal-Managed Teacher Accounts
          </p>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
            Create teacher login IDs, assign classes/sections, and reset passwords here. Teachers cannot create accounts or change their passwords.
          </p>
        </div>
      </div>

      {/* Top Action Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={openCreateModal}
          className="flex-1 py-2.5 px-4 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
        >
          <UserPlus className="w-4 h-4" />
          <span>+ Create Teacher Login</span>
        </button>
        <button
          type="button"
          onClick={loadTeachers}
          disabled={isLoading}
          className="p-2.5 rounded-xl bg-white border border-slate-200 text-[#244B3C] hover:bg-slate-50 shrink-0"
          aria-label="Refresh teacher logins"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading teacher accounts...</span>
        </div>
      ) : teachers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              No Teacher Logins Created Yet
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
              Tap &ldquo;+ Create Teacher Login&rdquo; above to add Staff IDs and passwords for your teachers.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 pb-4">
          {teachers.map((t) => {
            const isInactive = t.status === "Inactive";
            const isRevealed = Boolean(revealedPasswords[t.username]);
            const isBusy = busyUsername === t.username;
            const assignedLabel = formatTeacherScopeLabel(
              t.assignedGrade,
              t.assignedSection
            );

            return (
              <div
                key={t.username}
                className={`bg-white border rounded-2xl p-4 shadow-sm space-y-3 ${
                  isInactive ? "border-slate-200 opacity-75" : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm text-slate-900 truncate">
                        {t.name}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isInactive
                            ? "bg-slate-100 border-slate-200 text-slate-600"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700"
                        }`}
                      >
                        {isInactive ? "Inactive" : "Active"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      <span className="text-xs text-slate-600">
                        {t.title || "Class Teacher"}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] text-[11px] font-bold">
                        {assignedLabel}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleStatus(t)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold shrink-0 inline-flex items-center gap-1 ${
                      isInactive
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                        : "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                    }`}
                    title={isInactive ? "Activate account" : "Deactivate account"}
                    aria-label={
                      isInactive
                        ? `Activate ${t.username}`
                        : `Deactivate ${t.username}`
                    }
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{isInactive ? "Activate" : "Deactivate"}</span>
                  </button>
                </div>

                {/* Credentials Strip */}
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-slate-600">
                      Login ID:{" "}
                      <span className="font-mono font-bold text-[#244B3C]">
                        {t.username}
                      </span>
                    </p>
                    <p className="text-slate-600">
                      Password:{" "}
                      <span className="font-mono font-bold text-slate-900">
                        {isRevealed ? t.password : "••••••••"}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedPasswords((prev) => ({
                          ...prev,
                          [t.username]: !prev[t.username],
                        }))
                      }
                      className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                      aria-label={isRevealed ? "Hide password" : "Reveal password"}
                    >
                      {isRevealed ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyCredentials(t)}
                      className="p-2 rounded-lg bg-white border border-slate-200 text-[#244B3C] hover:bg-slate-50"
                      aria-label="Copy credentials"
                    >
                      {copiedUsername === t.username ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => openEditModal(t)}
                    className="flex-1 py-2 px-3 rounded-xl bg-[#FDF6EC] border border-amber-300 text-[#244B3C] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit / Reset Password</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDelete(t)}
                    className="py-2 px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-1 hover:bg-rose-100"
                    aria-label={`Delete ${t.username}`}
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

      {/* Create / Edit Teacher Login Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto">
            <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between">
              <h3 className="font-serif font-bold text-sm flex items-center gap-2">
                {editingUsername ? (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>Edit / Reset Teacher Login</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>Create Teacher Login</span>
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 space-y-3 text-xs">
              {modalError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Teacher Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Lakshmi Devi"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Login ID (Username) *
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingUsername)}
                  value={form.username}
                  onChange={(e) =>
                    setForm({ ...form, username: e.target.value.toLowerCase() })
                  }
                  placeholder="e.g. lakshmi.9d"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl font-mono text-slate-900 outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {editingUsername
                    ? "New Password (leave blank to keep current)"
                    : "Password *"}
                </label>
                <div className="relative">
                  <input
                    type={showModalPassword ? "text" : "password"}
                    required={!editingUsername}
                    value={form.password}
                    onChange={(e) =>
                      setForm({ ...form, password: e.target.value })
                    }
                    placeholder={
                      editingUsername
                        ? "Enter new password to reset"
                        : "Enter login password"
                    }
                    className="w-full pl-3 pr-10 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl font-mono text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showModalPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Assigned Class *
                    </label>
                    <ErpSelect
                      label="Select Assigned Class"
                      placeholder="Select Class"
                      value={form.assignedGrade}
                      onChange={(val) =>
                        setForm({ ...form, assignedGrade: val })
                      }
                      options={[
                        { value: "ALL", label: "All Classes" },
                        ...VALID_CLASSES.map((g) => ({ value: g, label: g })),
                      ]}
                      className="px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Assigned Section *
                    </label>
                    <ErpSelect
                      label="Select Assigned Section"
                      placeholder="Select Section"
                      value={form.assignedSection}
                      onChange={(val) =>
                        setForm({ ...form, assignedSection: val })
                      }
                      options={[
                        { value: "ALL", label: "All Sections" },
                        ...SECTIONS.map((s) => ({
                          value: s,
                          label: `Section ${s}`,
                        })),
                      ]}
                      className="px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-amber-800 bg-[#FDF6EC] border border-amber-200 rounded-xl px-3 py-2">
                  Teacher will only be able to view and edit this assigned class &amp; section.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Title / Role Label
                  </label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Class Teacher"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Account Status
                  </label>
                  <ErpSelect
                    label="Select Account Status"
                    value={form.status}
                    onChange={(val) =>
                      setForm({
                        ...form,
                        status: val === "Inactive" ? "Inactive" : "Active",
                      })
                    }
                    options={[
                      { value: "Active", label: "Active" },
                      { value: "Inactive", label: "Inactive" },
                    ]}
                    className="px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 py-2.5 rounded-xl bg-[#244B3C] text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>
                      {editingUsername ? "Save Changes" : "Create Login"}
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ErpConfirmModal
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || "Confirm Action"}
        description={confirmState?.description || ""}
        summary={confirmState?.summary}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        cancelLabel="Recheck"
        tone={confirmState?.tone || "save"}
        isBusy={isConfirmBusy}
        onCancel={() => {
          if (!isConfirmBusy) setConfirmState(null);
        }}
        onConfirm={async () => {
          if (!confirmState) return;
          setIsConfirmBusy(true);
          try {
            await confirmState.action();
            setConfirmState(null);
          } finally {
            setIsConfirmBusy(false);
          }
        }}
      />
    </ErpLayout>
  );
}
