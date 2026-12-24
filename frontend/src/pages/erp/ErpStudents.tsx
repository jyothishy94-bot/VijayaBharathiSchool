import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  Search,
  Plus,
  Upload,
  Edit3,
  Power,
  Trash2,
  X,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Users,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpSelect } from "@/components/ErpSelect";
import { useToast } from "@/hooks/use-toast";
import {
  BulkImportResult,
  ErpStudent,
  ErpUser,
  bulkImportErpStudents,
  createErpStudent,
  deleteErpStudent,
  fetchErpStudents,
  fetchSampleStudentsXlsxBase64,
  getStoredErpToken,
  getStoredErpUser,
  importErpStudentsFile,
  isIitEligible,
  subscribeErpDataUpdated,
  updateErpStudent,
} from "@/lib/erpApi";
import { buildSampleStudentsXlsxBase64, saveFileToDevice } from "@/lib/nativeDownload";
import { VALID_CLASSES } from "@/lib/firebase";

const SECTIONS = ["A", "B", "C", "D"] as const;

const REQUIRED_COLUMNS_LIST = [
  "Admission No",
  "Roll No",
  "Student Name",
  "Grade",
  "Section",
  "Stream",
  "Gender",
  "DOB",
  "Guardian Name",
  "Phone",
  "Address",
] as const;

const SAMPLE_STUDENT_ROWS: string[][] = [
  [
    "Admission No",
    "Roll No",
    "Student Name",
    "Grade",
    "Section",
    "Stream",
    "Gender",
    "DOB",
    "Guardian Name",
    "Phone",
    "Address",
  ],
  [
    "VBHS-2601",
    "1",
    "Aarav Kumar",
    "Class 9",
    "D",
    "IIT",
    "Male",
    "2012-04-15",
    "Ramesh Kumar",
    "9876543210",
    "Madanapalle",
  ],
  [
    "VBHS-2602",
    "2",
    "Ananya Reddy",
    "Class 8",
    "A",
    "",
    "Female",
    "2013-08-22",
    "Suresh Reddy",
    "9876543211",
    "Madanapalle",
  ],
];

const SAMPLE_CSV =
  "\uFEFF" +
  SAMPLE_STUDENT_ROWS.map((row) =>
    row
      .map((cell) =>
        /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
      )
      .join(",")
  ).join("\r\n") +
  "\r\n";

function splitCsvRow(line: string): string[] {
  const cols: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cols.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

const CSV_HEADER_ALIASES: Record<string, string> = {
  studentname: "studentName",
  student_name: "studentName",
  name: "studentName",
  birthdate: "birthDate",
  birth_date: "birthDate",
  dob: "birthDate",
  grade: "grade",
  class: "grade",
  classname: "grade",
  section: "section",
  stream: "stream",
  guardianname: "guardianName",
  guardian_name: "guardianName",
  guardian: "guardianName",
  parentname: "guardianName",
  phone: "phone",
  mobile: "phone",
  gender: "gender",
  rollno: "rollNo",
  roll_no: "rollNo",
  admissionno: "admissionNo",
  admission_no: "admissionNo",
  email: "email",
  address: "address",
};

function parseCsvStudents(text: string): Array<Record<string, string>> {
  const clean = text.replace(/^\uFEFF/, "").trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = splitCsvRow(lines[0]).map((h) => {
    const key = h.toLowerCase().replace(/[^a-z0-9_]/g, "");
    return CSV_HEADER_ALIASES[key] || h;
  });

  return lines.slice(1).map((line) => {
    const vals = splitCsvRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) row[h] = (vals[idx] || "").trim();
    });
    return row;
  });
}

const EMPTY_FORM: Partial<ErpStudent> = {
  admissionNo: "",
  studentName: "",
  birthDate: "",
  grade: "Class 9",
  section: "A",
  rollNo: "",
  stream: "",
  gender: "Male",
  guardianName: "",
  phone: "",
  email: "",
  address: "",
  status: "Active",
};

export default function ErpStudents() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const [students, setStudents] = useState<ErpStudent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const isTeacher = user?.role === "teacher" && Boolean(user.assignedGrade);
  const teacherGradeFilter =
    user?.assignedGrade?.toUpperCase() === "ALL" ? "All" : user?.assignedGrade || "All";
  const teacherSectionFilter =
    user?.assignedSection?.toUpperCase() === "ALL" ? "All" : user?.assignedSection || "All";
  const [myClassOnly, setMyClassOnly] = useState<boolean>(isTeacher);
  const [searchQ, setSearchQ] = useState("");
  const [gradeFilter, setGradeFilter] = useState<string>(
    isTeacher ? teacherGradeFilter : "All"
  );
  const [sectionFilter, setSectionFilter] = useState<string>(
    isTeacher ? teacherSectionFilter : "All"
  );

  // Add/Edit modal state
  const [showStudentModal, setShowStudentModal] = useState(false);
  const [editingAdmNo, setEditingAdmNo] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<ErpStudent>>(EMPTY_FORM);
  const [savingStudent, setSavingStudent] = useState(false);
  const [modalError, setModalError] = useState("");

  // Excel / CSV Import modal state
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [selectedImportFile, setSelectedImportFile] = useState<File | null>(null);
  const [csvRows, setCsvRows] = useState<Array<Record<string, string>>>([]);
  const [csvFileName, setCsvFileName] = useState("");
  const [importingCsv, setImportingCsv] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState<"csv" | "xlsx" | null>(null);
  const [csvResult, setCsvResult] = useState<BulkImportResult | null>(null);
  const [csvError, setCsvError] = useState("");

  type StudentConfirmAction =
    | { type: "saveStudent" }
    | { type: "toggleStatus"; student: ErpStudent }
    | { type: "hardDelete"; student: ErpStudent }
    | { type: "importCsv" };
  const [confirmAction, setConfirmAction] = useState<StudentConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role === "parent") {
      setLocation("/home");
    }
  }, [user, setLocation]);

  const loadStudents = async (override?: {
    grade?: string;
    section?: string;
    q?: string;
  }) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const effectiveGrade =
        override?.grade !== undefined
          ? override.grade
          : myClassOnly && user?.assignedGrade
            ? user.assignedGrade
            : gradeFilter;
      const effectiveSection =
        override?.section !== undefined
          ? override.section
          : myClassOnly && user?.assignedSection
            ? user.assignedSection
            : sectionFilter;
      const list = await fetchErpStudents({
        grade: effectiveGrade,
        section: effectiveSection,
        q: override?.q !== undefined ? override.q : searchQ,
      });
      setStudents(list);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load student directory.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!user || user.role === "parent") return;
    loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeFilter, sectionFilter, myClassOnly, searchQ]);

  useEffect(() => {
    if (!user || user.role === "parent") return;
    const onFocus = () => {
      loadStudents();
    };
    window.addEventListener("focus", onFocus);
    const unsubscribeSync = subscribeErpDataUpdated(["students"], () => {
      void loadStudents();
    });
    return () => {
      window.removeEventListener("focus", onFocus);
      unsubscribeSync();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeFilter, sectionFilter, myClassOnly, searchQ]);

  if (!user || user.role === "parent") {
    return null;
  }

  const openAddModal = () => {
    setEditingAdmNo(null);
    setModalError("");
    setFormData({
      ...EMPTY_FORM,
      grade: user.assignedGrade || (gradeFilter !== "All" ? gradeFilter : "Class 9"),
      section: user.assignedSection || (sectionFilter !== "All" ? sectionFilter : "A"),
    });
    setShowStudentModal(true);
  };

  const openEditModal = (stu: ErpStudent) => {
    setEditingAdmNo(stu.admissionNo);
    setModalError("");
    setFormData({ ...stu });
    setShowStudentModal(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError("");
    if (!formData.studentName?.trim() || !formData.birthDate?.trim() || !formData.grade) {
      setModalError("Student Name, Date of Birth, and Grade are required.");
      return;
    }
    setSavingStudent(true);
    try {
      const payload: Partial<ErpStudent> = {
        ...formData,
        stream: isIitEligible(formData.grade, formData.section) ? "IIT" : "",
      };
      const saved = editingAdmNo
        ? await updateErpStudent(editingAdmNo, payload)
        : await createErpStudent(payload);

      const currentGrade =
        myClassOnly && user.assignedGrade ? user.assignedGrade : gradeFilter;
      const currentSection =
        myClassOnly && user.assignedSection ? user.assignedSection : sectionFilter;

      let nextGrade = currentGrade;
      let nextSection = currentSection;
      let nextSearch = searchQ;

      if (currentGrade !== "All" && saved.grade !== currentGrade) {
        nextGrade = saved.grade;
        setGradeFilter(saved.grade);
        if (myClassOnly) setMyClassOnly(false);
      }
      if (currentSection !== "All" && saved.section !== currentSection) {
        nextSection = saved.section;
        setSectionFilter(saved.section);
        if (myClassOnly) setMyClassOnly(false);
      }
      if (searchQ.trim()) {
        nextSearch = "";
        setSearchQ("");
      }

      setShowStudentModal(false);
      await loadStudents({
        grade: nextGrade,
        section: nextSection,
        q: nextSearch,
      });
      toast({
        title: "Student profile saved to Firebase",
        description: `${saved.studentName} (${saved.admissionNo}) — ${saved.grade} Sec ${saved.section}`,
      });
    } catch (err: any) {
      const msg = err.message || "Failed to save student.";
      setModalError(msg);
      toast({
        title: "Save Failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setSavingStudent(false);
    }
  };

  const handleToggleStatus = async (stu: ErpStudent) => {
    try {
      await deleteErpStudent(stu.admissionNo, false);
      await loadStudents();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to update student status.");
    }
  };

  const handleHardDelete = async (stu: ErpStudent) => {
    try {
      await deleteErpStudent(stu.admissionNo, true);
      await loadStudents();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to remove student.");
    }
  };

  const handleDownloadSampleCsv = async () => {
    setDownloadingTemplate("csv");
    try {
      const base64Data = btoa(unescape(encodeURIComponent(SAMPLE_CSV)));
      const res = await saveFileToDevice({
        base64Data,
        fileName: "VBHS_Students_Sample.csv",
        mimeType: "text/csv",
      });
      toast({
        title: "Sample CSV Ready",
        description:
          res.method === "android"
            ? "Saved VBHS_Students_Sample.csv to Downloads."
            : "Downloaded VBHS_Students_Sample.csv.",
      });
    } catch (err: any) {
      toast({
        title: "Download Failed",
        description: err?.message || "Could not download Sample CSV.",
        variant: "destructive",
      });
    } finally {
      setDownloadingTemplate(null);
    }
  };

  const handleDownloadSampleExcel = async () => {
    setDownloadingTemplate("xlsx");
    try {
      let base64Data: string;
      try {
        base64Data = await fetchSampleStudentsXlsxBase64();
      } catch {
        base64Data = buildSampleStudentsXlsxBase64(SAMPLE_STUDENT_ROWS);
      }
      const res = await saveFileToDevice({
        base64Data,
        fileName: "VBHS_Students_Sample.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      toast({
        title: "Sample XLSX Ready",
        description:
          res.method === "android"
            ? "Saved VBHS_Students_Sample.xlsx to Downloads."
            : "Downloaded VBHS_Students_Sample.xlsx.",
      });
    } catch (err: any) {
      toast({
        title: "Download Failed",
        description: err?.message || "Could not download Sample Excel.",
        variant: "destructive",
      });
    } finally {
      setDownloadingTemplate(null);
    }
  };

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setCsvError("");
    setCsvResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedImportFile(file);
    setCsvFileName(file.name);

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
      setCsvRows([]);
      return;
    }

    const text = await file.text();
    const parsed = parseCsvStudents(text);
    if (parsed.length === 0) {
      setCsvError("No data rows found in CSV. Check headers against the sample template.");
      setCsvRows([]);
      return;
    }
    setCsvRows(parsed);
  };

  const handleCommitCsv = async () => {
    if (!selectedImportFile && csvRows.length === 0) return;
    setImportingCsv(true);
    setCsvError("");
    try {
      const result = selectedImportFile
        ? await importErpStudentsFile(selectedImportFile)
        : await bulkImportErpStudents(csvRows);
      setCsvResult(result);
      await loadStudents();
      if (result.imported + result.updated > 0) {
        toast({
          title: "Students Imported to Firebase",
          description: `Imported ${result.imported}, updated ${result.updated} student record(s).`,
        });
      }
    } catch (err: any) {
      setCsvError(err.message || "Excel / CSV import failed.");
    } finally {
      setImportingCsv(false);
    }
  };

  return (
    <ErpLayout user={user} title="Student Directory" showBack>
      <div className="flex flex-col gap-4">
        {/* Actions Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-serif text-lg font-bold text-slate-900">Class &amp; Section Roster</h2>
            <p className="text-xs text-slate-600">{students.length} student(s) shown</p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadStudents()}
              disabled={isLoading}
              className="border-slate-200 bg-white text-slate-700 rounded-xl px-2.5"
              aria-label="Refresh students"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedImportFile(null);
                setCsvRows([]);
                setCsvFileName("");
                setCsvResult(null);
                setCsvError("");
                setShowCsvModal(true);
              }}
              className="border-slate-200 bg-white text-slate-800 font-semibold rounded-xl"
            >
              <Upload className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
              Import Excel / CSV
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={openAddModal}
              className="bg-[#244B3C] hover:opacity-95 text-white font-semibold rounded-xl"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add Student
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm flex flex-col gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search Admission No., Name, Guardian, Phone..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#244B3C] rounded-xl text-sm text-slate-900 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isTeacher && (
              <button
                type="button"
                onClick={() => {
                  const next = !myClassOnly;
                  setMyClassOnly(next);
                  if (next && user.assignedGrade) {
                    setGradeFilter(user.assignedGrade);
                    setSectionFilter(user.assignedSection || "All");
                  } else {
                    setGradeFilter("All");
                    setSectionFilter("All");
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  myClassOnly
                    ? "bg-[#244B3C] text-white border-[#244B3C]"
                    : "bg-slate-50 text-slate-700 border-slate-200"
                }`}
              >
                {myClassOnly
                  ? `My Class (${user.assignedGrade}-${user.assignedSection})`
                  : "All Classes"}
              </button>
            )}

            <ErpSelect
              label="Select Class"
              value={gradeFilter}
              disabled={myClassOnly}
              onChange={setGradeFilter}
              options={[
                { value: "All", label: "All Classes" },
                ...VALID_CLASSES.map((g) => ({ value: g, label: g })),
              ]}
              className="flex-1 min-w-[120px] px-3 py-2 text-xs"
            />

            <ErpSelect
              label="Select Section"
              value={sectionFilter}
              disabled={myClassOnly}
              onChange={setSectionFilter}
              options={[
                { value: "All", label: "All Sections" },
                ...SECTIONS.map((s) => ({ value: s, label: `Section ${s}` })),
              ]}
              className="flex-1 min-w-[110px] px-3 py-2 text-xs"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {errorMsg}
          </div>
        )}

        {/* Student List */}
        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
            <span className="text-xs font-medium">Loading student records...</span>
          </div>
        ) : students.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center text-center text-slate-500">
            <Users className="w-10 h-10 mb-2 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">No Students Enrolled Yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Tap &quot;+ Add Student&quot; or &quot;Import Excel / CSV&quot; to add real student records.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {students.map((stu) => (
              <div
                key={stu.admissionNo}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#1d4ed8]">
                        {stu.admissionNo}
                      </span>
                      {isIitEligible(stu.grade, stu.section) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          IIT
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-slate-900 text-sm sm:text-base mt-0.5">
                      {stu.studentName}
                    </h4>
                    <p className="text-xs text-slate-600">
                      {stu.grade} – Sec {stu.section} • Roll {stu.rollNo || "—"}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      stu.status === "Active"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-slate-100 text-slate-600 border border-slate-200"
                    }`}
                  >
                    {stu.status}
                  </span>
                </div>

                <div className="text-xs text-slate-600 grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <span className="text-slate-400 block">DOB</span>
                    <span className="font-medium text-slate-800">{stu.birthDate || "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Guardian</span>
                    <span className="font-medium text-slate-800">
                      {stu.guardianName || "—"} {stu.phone ? `(${stu.phone})` : ""}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEditModal(stu)}
                    className="text-xs rounded-lg border-slate-200 h-8"
                  >
                    <Edit3 className="w-3.5 h-3.5 mr-1" /> Edit
                  </Button>
                  {user.role === "principal" && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmAction({ type: "toggleStatus", student: stu })}
                        className="text-xs rounded-lg border-slate-200 text-amber-700 h-8"
                      >
                        <Power className="w-3.5 h-3.5 mr-1" />
                        {stu.status === "Active" ? "Inactive" : "Active"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmAction({ type: "hardDelete", student: stu })}
                        className="text-xs rounded-lg border-rose-200 text-rose-600 h-8"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Student Modal */}
      {showStudentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-serif text-base font-bold text-slate-900">
                {editingAdmNo ? `Edit Student (${editingAdmNo})` : "Add Student"}
              </h3>
              <button
                type="button"
                onClick={() => setShowStudentModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setModalError("");
                if (!formData.studentName?.trim() || (!editingAdmNo && !formData.birthDate?.trim()) || !formData.grade) {
                  setModalError(editingAdmNo ? "Student Name and Grade are required." : "Student Name, Date of Birth, and Grade are required.");
                  return;
                }
                setConfirmAction({ type: "saveStudent" });
              }}
              className="overflow-y-auto p-5 space-y-3.5"
            >
              {modalError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Student Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.studentName || ""}
                    onChange={(e) => setFormData({ ...formData, studentName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Date of Birth {editingAdmNo ? "" : "* "}(for Student Login)
                  </label>
                  <input
                    type="date"
                    required={!editingAdmNo}
                    value={formData.birthDate || ""}
                    onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Admission No. {editingAdmNo ? "" : "(auto if blank)"}
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(editingAdmNo)}
                    value={formData.admissionNo || ""}
                    onChange={(e) => setFormData({ ...formData, admissionNo: e.target.value })}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 uppercase outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Roll No. (auto if blank)
                  </label>
                  <input
                    type="text"
                    value={formData.rollNo || ""}
                    onChange={(e) => setFormData({ ...formData, rollNo: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Grade *</label>
                  <ErpSelect
                    label="Select Class"
                    value={formData.grade || "Class 9"}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        grade: val,
                        stream: isIitEligible(val, formData.section) ? "IIT" : "",
                      })
                    }
                    options={VALID_CLASSES.map((g) => ({ value: g, label: g }))}
                    className="px-3 py-2 text-sm font-medium"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Section *</label>
                  <ErpSelect
                    label="Select Section"
                    value={formData.section || "A"}
                    onChange={(val) =>
                      setFormData({
                        ...formData,
                        section: val,
                        stream: isIitEligible(formData.grade, val) ? "IIT" : "",
                      })
                    }
                    options={SECTIONS.map((s) => ({ value: s, label: `Section ${s}` }))}
                    className="px-3 py-2 text-sm font-medium"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Gender</label>
                  <ErpSelect
                    label="Select Gender"
                    value={formData.gender || "Male"}
                    onChange={(val) => setFormData({ ...formData, gender: val })}
                    options={[
                      { value: "Male", label: "Male" },
                      { value: "Female", label: "Female" },
                    ]}
                    className="px-3 py-2 text-sm font-medium"
                  />
                </div>

                {isIitEligible(formData.grade, formData.section) && (
                  <div className="sm:col-span-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FDF6EC] border border-amber-200 text-xs">
                    <span className="font-semibold text-slate-700">
                      Track (Class 6–9 Section D)
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                      IIT
                    </span>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Guardian Name
                  </label>
                  <input
                    type="text"
                    value={formData.guardianName || ""}
                    onChange={(e) => setFormData({ ...formData, guardianName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Phone</label>
                  <input
                    type="tel"
                    value={formData.phone || ""}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Address</label>
                  <input
                    type="text"
                    value={formData.address || ""}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowStudentModal(false)}
                  className="rounded-xl border-slate-200"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={savingStudent}
                  className="bg-[#244B3C] text-white rounded-xl font-semibold"
                >
                  {savingStudent ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                      Saving...
                    </>
                  ) : editingAdmNo ? (
                    "Save Changes"
                  ) : (
                    "Create Student"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Excel / CSV Modal */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-serif text-base font-bold text-slate-900">Import Excel / CSV</h3>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-3.5">
              {/* Inline Required Columns Reference Card */}
              <div className="bg-[#FDF6EC] border border-amber-200 rounded-xl p-3 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#244B3C]">
                  Required Columns Reference
                </p>
                <div className="flex flex-wrap gap-1">
                  {REQUIRED_COLUMNS_LIST.map((col) => (
                    <span
                      key={col}
                      className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[10px] font-semibold text-slate-800"
                    >
                      {col}
                    </span>
                  ))}
                </div>
                <p className="text-[10px] text-slate-600 leading-relaxed">
                  <strong>Student Name</strong> and <strong>Grade</strong> are required (e.g. Class 9). Blank Admission No / Roll No are auto-generated; blank DOB defaults to 2013-01-01.
                </p>
              </div>

              {/* Sample Template Downloads */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={downloadingTemplate !== null}
                  onClick={handleDownloadSampleCsv}
                  className="flex items-center justify-center gap-2 whitespace-nowrap px-4 py-2.5 rounded-xl font-semibold text-sm border border-slate-200 bg-white text-[#244B3C] hover:bg-slate-50 disabled:opacity-60"
                >
                  {downloadingTemplate === "csv" ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingTemplate !== null}
                  onClick={handleDownloadSampleExcel}
                  className="flex items-center justify-center gap-2 whitespace-nowrap px-4 py-2.5 rounded-xl font-semibold text-sm border border-amber-300 bg-[#FDF6EC] text-[#244B3C] hover:bg-amber-50 disabled:opacity-60"
                >
                  {downloadingTemplate === "xlsx" ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>XLSX</span>
                </button>
              </div>

              <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center bg-slate-50/50">
                <input
                  id="erpCsvInput"
                  type="file"
                  accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={handleCsvFileChange}
                  className="hidden"
                />
                <label htmlFor="erpCsvInput" className="cursor-pointer flex flex-col items-center gap-1.5">
                  <Upload className="w-6 h-6 text-[#244B3C]" />
                  <span className="text-xs font-semibold text-slate-800">
                    {csvFileName || "Tap to select an Excel (.xlsx) or CSV (.csv) file"}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {csvRows.length > 0
                      ? `${csvRows.length} CSV rows ready`
                      : selectedImportFile
                        ? "Excel workbook ready to import"
                        : "Supports .xlsx, .xls, and UTF-8 .csv"}
                  </span>
                </label>
              </div>

              {csvError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{csvError}</span>
                </div>
              )}

              {csvResult && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Import Complete</span>
                  </div>
                  <p>
                    Imported: <strong>{csvResult.imported}</strong> • Updated:{" "}
                    <strong>{csvResult.updated}</strong> • Skipped:{" "}
                    <strong>{csvResult.skipped}</strong>
                  </p>
                </div>
              )}

              {csvRows.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                    Preview ({Math.min(5, csvRows.length)} of {csvRows.length} rows)
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 px-2.5">Name</th>
                        <th className="py-1.5 px-2.5">DOB</th>
                        <th className="py-1.5 px-2.5">Grade</th>
                        <th className="py-1.5 px-2.5">Sec</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {csvRows.slice(0, 5).map((r, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-2.5 font-medium">{r.studentName}</td>
                          <td className="py-1.5 px-2.5 text-slate-600">{r.birthDate || "2013-01-01"}</td>
                          <td className="py-1.5 px-2.5 text-slate-600">{r.grade}</td>
                          <td className="py-1.5 px-2.5 text-slate-600">{r.section || "A"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2 bg-slate-50">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCsvModal(false)}
                className="rounded-xl border-slate-200 bg-white"
              >
                Close
              </Button>
              <Button
                type="button"
                disabled={(!selectedImportFile && csvRows.length === 0) || importingCsv}
                onClick={() => setConfirmAction({ type: "importCsv" })}
                className="bg-[#244B3C] text-white rounded-xl font-semibold"
              >
                {importingCsv
                  ? "Importing..."
                  : csvRows.length > 0
                    ? `Import ${csvRows.length} Student(s)`
                    : "Import File"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ErpConfirmModal
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === "saveStudent"
            ? editingAdmNo
              ? "Save Student Changes?"
              : "Create Student Profile?"
            : confirmAction?.type === "toggleStatus"
              ? confirmAction.student.status === "Active"
                ? "Mark Student Inactive?"
                : "Activate Student?"
              : confirmAction?.type === "hardDelete"
                ? "Permanently Delete Student?"
                : "Import Students to ERP?"
        }
        description={
          confirmAction?.type === "saveStudent"
            ? editingAdmNo
              ? "This will update the student's official profile in Firebase."
              : "This will register a new student and parent ERP login in Firebase."
            : confirmAction?.type === "toggleStatus"
              ? "This changes whether the student appears in active rolls and portals."
              : confirmAction?.type === "hardDelete"
                ? "This permanently removes the student record from ERP."
                : "This will bulk-import or update student records in Firebase."
        }
        summary={
          confirmAction?.type === "saveStudent"
            ? `${formData.studentName || ""} • ${formData.grade || ""} Sec ${formData.section || "A"}`
            : confirmAction?.type === "toggleStatus" || confirmAction?.type === "hardDelete"
              ? `${confirmAction.student.studentName} (${confirmAction.student.admissionNo}) — ${confirmAction.student.grade} Sec ${confirmAction.student.section}`
              : confirmAction?.type === "importCsv"
                ? csvRows.length > 0
                  ? `${csvRows.length} student row(s) from ${csvFileName || "CSV"}`
                  : selectedImportFile?.name || "Selected import file"
                : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone={
          confirmAction?.type === "hardDelete"
            ? "danger"
            : confirmAction?.type === "toggleStatus" && confirmAction.student.status === "Active"
              ? "warning"
              : "save"
        }
        isBusy={confirmBusy || savingStudent || importingCsv}
        onCancel={() => {
          if (!confirmBusy && !savingStudent && !importingCsv) {
            setConfirmAction(null);
          }
        }}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmBusy(true);
          try {
            if (confirmAction.type === "saveStudent") {
              await handleSaveStudent({ preventDefault: () => {} } as React.FormEvent);
            } else if (confirmAction.type === "toggleStatus") {
              await handleToggleStatus(confirmAction.student);
            } else if (confirmAction.type === "hardDelete") {
              await handleHardDelete(confirmAction.student);
            } else if (confirmAction.type === "importCsv") {
              await handleCommitCsv();
            }
          } finally {
            setConfirmBusy(false);
            setConfirmAction(null);
          }
        }}
      />
    </ErpLayout>
  );
}
