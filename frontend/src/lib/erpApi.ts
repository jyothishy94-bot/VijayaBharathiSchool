import { getBackendUrl } from "./firebase";
import { bytesToBase64 } from "./nativeDownload";

export type ErpRole = "principal" | "teacher" | "parent";

export interface ErpUser {
  username: string;
  role: ErpRole;
  name: string;
  title: string;
  assignedGrade: string;
  assignedSection: string;
  admissionNo: string;
}

export interface ErpStudent {
  id?: string;
  admissionNo: string;
  rollNo: string;
  studentName: string;
  grade: string;
  section: string;
  stream: "IIT" | "" | string;
  gender: "Male" | "Female" | string;
  guardianName: string;
  phone: string;
  email: string;
  birthDate: string;
  address: string;
  status: "Active" | "Inactive" | string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ErpSummary {
  totalStudents?: number;
  activeStudents?: number;
  classesCovered?: number;
  classCounts?: Record<string, number>;
  sectionCounts?: Record<string, number>;
  iitStudents?: number;
  streamCounts?: { IIT?: number; IIT_FOUNDATION?: number };
  student?: ErpStudent;
}

export interface BulkImportResult {
  success: boolean;
  imported: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; error: string }>;
}

export const ERP_TOKEN_STORAGE_KEY = "vbhs_erp_token";
export const ERP_USER_STORAGE_KEY = "vbhs_erp_user";

export function getStoredErpToken(): string {
  try {
    return (typeof localStorage !== "undefined" && localStorage.getItem(ERP_TOKEN_STORAGE_KEY)) || "";
  } catch {
    return "";
  }
}

export function normalizeErpUser(raw: Partial<ErpUser>): ErpUser {
  const rawGrade = String(raw.assignedGrade || "").trim();
  const rawSection = String(raw.assignedSection || "").trim().toUpperCase();
  return {
    username: String(raw.username || ""),
    role: (raw.role || "parent") as ErpRole,
    name: String(raw.name || ""),
    title: String(raw.title || ""),
    assignedGrade: rawGrade.toUpperCase() === "ALL" ? "ALL" : rawGrade,
    assignedSection: rawSection === "ALL" ? "ALL" : rawSection,
    admissionNo: String(raw.admissionNo || "").trim(),
  };
}

export function getStoredErpUser(): ErpUser | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(ERP_USER_STORAGE_KEY) : null;
    if (!raw) return null;
    return normalizeErpUser(JSON.parse(raw) as Partial<ErpUser>);
  } catch {
    return null;
  }
}

function saveErpSession(token: string, user: ErpUser): void {
  const normalized = normalizeErpUser(user);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ERP_TOKEN_STORAGE_KEY, token);
      localStorage.setItem(ERP_USER_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export const ERP_DEACTIVATED_EVENT = "vbhs-erp-deactivated";

export class ErpApiError extends Error {
  code?: string;
  status?: number;
  transcript?: string;
  constructor(message: string, code?: string, status?: number, transcript?: string) {
    super(message);
    this.name = "ErpApiError";
    this.code = code;
    this.status = status;
    this.transcript = transcript;
  }
}

export function isAccountDeactivatedError(err: unknown): boolean {
  if (err instanceof ErpApiError && err.code === "ACCOUNT_DEACTIVATED") {
    return true;
  }
  const anyErr = err as { code?: string; message?: string } | null;
  return Boolean(
    anyErr &&
      (anyErr.code === "ACCOUNT_DEACTIVATED" ||
        String(anyErr.message || "").toLowerCase().includes("deactivated by the principal"))
  );
}

export function erpLogout(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(ERP_TOKEN_STORAGE_KEY);
      localStorage.removeItem(ERP_USER_STORAGE_KEY);
    }
    if (typeof sessionStorage !== "undefined") {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith("vbhs_erp_ai_chat::")) {
          sessionStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export async function erpLogoutAsync(): Promise<void> {
  try {
    const token = getStoredErpToken();
    if (token) {
      await fetch(getBackendUrl("/api/erp/logout"), {
        method: "POST",
        headers: { "X-ERP-Token": token },
      }).catch(() => undefined);
    }
  } finally {
    erpLogout();
  }
}

function getErpAuthHeaders(): Record<string, string> {
  const token = getStoredErpToken();
  return token ? { "X-ERP-Token": token } : {};
}

async function parseError(response: Response, fallback: string): Promise<ErpApiError> {
  try {
    const data = await response.json();
    const code = data?.code ? String(data.code) : undefined;
    const msg = data?.error ? String(data.error) : fallback;
    const transcript = data?.transcript ? String(data.transcript) : undefined;
    if (code === "ACCOUNT_DEACTIVATED" && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(ERP_DEACTIVATED_EVENT, { detail: { message: msg } })
      );
    }
    return new ErpApiError(msg, code, response.status, transcript);
  } catch {
    // Ignore non-JSON body
  }
  return new ErpApiError(fallback, undefined, response.status);
}

export async function erpLoginParent(admissionNo: string, birthDate: string): Promise<ErpUser> {
  const response = await fetch(getBackendUrl("/api/erp/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      loginType: "parent",
      admissionNo: admissionNo.trim(),
      birthDate: birthDate.trim(),
    }),
  });

  if (!response.ok) {
    throw await parseError(response, "Admission Number and Date of Birth do not match our records.");
  }

  const data = await response.json();
  const normalizedUser = normalizeErpUser(data.user || {});
  saveErpSession(data.token, normalizedUser);
  return normalizedUser;
}

export async function erpLoginStaff(username: string, password: string): Promise<ErpUser> {
  const response = await fetch(getBackendUrl("/api/erp/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      loginType: "staff",
      username: username.trim(),
      password: password.trim(),
    }),
  });

  if (!response.ok) {
    throw await parseError(response, "Invalid Staff ID or password.");
  }

  const data = await response.json();
  const normalizedUser = normalizeErpUser(data.user || {});
  saveErpSession(data.token, normalizedUser);
  return normalizedUser;
}

export async function getErpMe(): Promise<{ user: ErpUser; summary: ErpSummary }> {
  const response = await fetch(getBackendUrl(`/api/erp/me?_t=${Date.now()}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });

  if (!response.ok) {
    const parsedErr = await parseError(response, "Session expired. Please sign in again.");
    if (response.status === 401) {
      erpLogout();
    }
    throw parsedErr;
  }

  const data = await response.json();
  const normalizedUser = normalizeErpUser(data.user || {});
  if (data.user) {
    const token = getStoredErpToken();
    if (token) saveErpSession(token, normalizedUser);
  }
  return { user: normalizedUser, summary: data.summary };
}

export async function fetchErpStudents(filters?: {
  grade?: string;
  section?: string;
  q?: string;
  status?: string;
}): Promise<ErpStudent[]> {
  const params = new URLSearchParams();
  if (filters?.grade && filters.grade !== "All") params.set("grade", filters.grade);
  if (filters?.section && filters.section !== "All") params.set("section", filters.section);
  if (filters?.status && filters.status !== "All") params.set("status", filters.status);
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  params.set("_t", String(Date.now()));

  const qs = params.toString();
  const response = await fetch(getBackendUrl(`/api/erp/students?${qs}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });

  if (!response.ok) {
    throw await parseError(response, "Failed to load student directory.");
  }
  const data = await response.json();
  return (data.students || []) as ErpStudent[];
}

export async function createErpStudent(payload: Partial<ErpStudent>): Promise<ErpStudent> {
  const response = await fetch(getBackendUrl("/api/erp/students"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseError(response, "Failed to create student record.");
  }
  const data = await response.json();
  return data.student as ErpStudent;
}

export async function updateErpStudent(
  admissionNo: string,
  payload: Partial<ErpStudent>
): Promise<ErpStudent> {
  const response = await fetch(getBackendUrl(`/api/erp/students/${encodeURIComponent(admissionNo)}`), {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseError(response, "Failed to update student record.");
  }
  const data = await response.json();
  return data.student as ErpStudent;
}

export async function deleteErpStudent(
  admissionNo: string,
  hard = false
): Promise<{ student?: ErpStudent; deleted?: boolean }> {
  const suffix = hard ? "?hard=true" : "";
  const response = await fetch(
    getBackendUrl(`/api/erp/students/${encodeURIComponent(admissionNo)}${suffix}`),
    {
      method: "DELETE",
      headers: getErpAuthHeaders(),
    }
  );

  if (!response.ok) {
    throw await parseError(response, "Failed to update student status.");
  }
  return response.json();
}

export async function bulkImportErpStudents(
  students: Array<Record<string, string>>
): Promise<BulkImportResult> {
  const response = await fetch(getBackendUrl("/api/erp/students/bulk"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify({ students }),
  });

  if (!response.ok) {
    throw await parseError(response, "Bulk CSV import failed.");
  }
  return response.json();
}

export async function importErpStudentsFile(file: File): Promise<BulkImportResult> {
  const buffer = await file.arrayBuffer();
  const base64Data = bytesToBase64(new Uint8Array(buffer));
  const response = await fetch(getBackendUrl("/api/erp/students/import-file"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify({
      fileName: file.name,
      base64Data,
    }),
  });

  if (!response.ok) {
    throw await parseError(response, "Excel / CSV import failed.");
  }
  return response.json();
}

export async function fetchSampleStudentsXlsxBase64(): Promise<string> {
  const response = await fetch(
    getBackendUrl(`/api/erp/students/sample-xlsx?_t=${Date.now()}`),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to generate sample Excel template.");
  }
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("Invalid Excel file payload received from server.");
  }
  return bytesToBase64(bytes);
}

export type AttendanceStatus = "Present" | "Absent";
export type AttendanceDayType = "working" | "holiday";
export type StudentAttendanceLogStatus = AttendanceStatus | "Holiday";

export interface ClassAttendanceStudent {
  admissionNo: string;
  rollNo: string;
  studentName: string;
  gender: string;
  phone?: string;
  guardianName?: string;
  status: AttendanceStatus;
}

export interface ClassAttendanceResponse {
  grade: string;
  section: string;
  date: string;
  dayType: AttendanceDayType;
  holidayReason: string;
  isDefaultSunday: boolean;
  alreadyMarked: boolean;
  lockedForTeacher?: boolean;
  markedByName: string;
  updatedAt: string;
  schoolPhone?: string;
  students: ClassAttendanceStudent[];
}

export interface ClassAttendanceSummaryStudent {
  admissionNo: string;
  rollNo: string;
  studentName: string;
  workingDays: number;
  present: number;
  absent: number;
  holidays: number;
  percentage: number;
}

export interface ClassAttendanceSummaryResponse {
  grade: string;
  section: string;
  month: string;
  workingDays: number;
  holidaysCount: number;
  students: ClassAttendanceSummaryStudent[];
}

export interface AttendanceStats {
  workingDays: number;
  present: number;
  absent: number;
  holidays: number;
  percentage: number;
}

export interface StudentAttendanceResponse {
  academicYear: AttendanceStats;
  month: AttendanceStats & { month: string };
  todayStatus: "Holiday" | "Present" | "Absent" | "Pending";
  todayHolidayReason: string;
  todayDate: string;
  recentLogs: Array<{
    date: string;
    status: StudentAttendanceLogStatus;
    holidayReason?: string;
  }>;
}

export async function fetchClassAttendance(
  grade: string,
  section: string,
  date: string
): Promise<ClassAttendanceResponse> {
  const qs = new URLSearchParams({
    grade,
    section,
    date,
    _t: String(Date.now()),
  });
  const response = await fetch(getBackendUrl(`/api/erp/attendance?${qs.toString()}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to load class attendance.");
  }
  return response.json();
}

export async function saveClassAttendance(payload: {
  grade: string;
  section: string;
  date: string;
  dayType: AttendanceDayType;
  holidayReason?: string;
  applyAllClasses?: boolean;
  records?: Record<string, AttendanceStatus>;
}): Promise<{
  ok: boolean;
  dayType: AttendanceDayType;
  holidayReason?: string;
  classesUpdated?: number;
  summary?: { total: number; present: number; absent: number };
}> {
  const response = await fetch(getBackendUrl("/api/erp/attendance"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to save daily attendance.");
  }
  return response.json();
}

export async function fetchClassAttendanceSummary(
  grade: string,
  section: string,
  month: string
): Promise<ClassAttendanceSummaryResponse> {
  const qs = new URLSearchParams({
    grade,
    section,
    month,
    _t: String(Date.now()),
  });
  const response = await fetch(
    getBackendUrl(`/api/erp/attendance/summary?${qs.toString()}`),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load attendance report.");
  }
  return response.json();
}

export async function fetchStudentAttendance(
  admissionNo: string,
  month?: string
): Promise<StudentAttendanceResponse> {
  const qs = new URLSearchParams({ _t: String(Date.now()) });
  if (month) qs.set("month", month);
  const response = await fetch(
    getBackendUrl(
      `/api/erp/attendance/student/${encodeURIComponent(admissionNo)}?${qs.toString()}`
    ),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load student attendance.");
  }
  return response.json();
}

// --- Phase 3A: Fee Ledger & Printable Digital Receipts ---

export interface ErpFeePayment {
  receiptNo: string;
  date: string;
  amount: number;
  feeHead: string;
  paymentMode: string;
  remarks: string;
  recordedBy: string;
  recordedAt: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface ErpStudentFeeLedger {
  admissionNo: string;
  rollNo: string;
  studentName: string;
  grade: string;
  section: string;
  guardianName: string;
  isIit: boolean;
  totalFee: number;
  iitFee: number;
  concession: number;
  grossTotal: number;
  netFee: number;
  paidAmount: number;
  balanceDue: number;
  iitPaid: number;
  iitBalanceDue: number;
  regularPaid: number;
  regularBalanceDue: number;
  payments: ErpFeePayment[];
  updatedAt?: string;
}

export interface ErpClassFeesResponse {
  students: ErpStudentFeeLedger[];
  totals: {
    totalExpected: number;
    totalCollected: number;
    totalPending: number;
  };
}

export interface ErpStudentFeesResponse {
  student: {
    admissionNo: string;
    studentName: string;
    grade: string;
    section: string;
    rollNo: string;
    guardianName: string;
    isIit?: boolean;
  };
  isIit: boolean;
  totalFee: number;
  iitFee: number;
  concession: number;
  grossTotal: number;
  netFee: number;
  paidAmount: number;
  balanceDue: number;
  iitPaid: number;
  iitBalanceDue: number;
  regularPaid: number;
  regularBalanceDue: number;
  payments: ErpFeePayment[];
}

export async function fetchClassFees(
  grade?: string,
  section?: string,
  q?: string
): Promise<ErpClassFeesResponse> {
  const qs = new URLSearchParams({ _t: String(Date.now()) });
  if (grade && grade !== "All") qs.set("grade", grade);
  if (section && section !== "All") qs.set("section", section);
  if (q && q.trim()) qs.set("q", q.trim());

  const response = await fetch(getBackendUrl(`/api/erp/fees?${qs.toString()}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to load fee ledgers.");
  }
  return response.json();
}

export async function saveFeeStructure(payload: {
  admissionNo?: string;
  grade?: string;
  section?: string;
  applyToClass?: boolean;
  totalFee: number;
  iitFee?: number;
  concession: number;
}): Promise<{ ok: boolean; updatedCount: number }> {
  const response = await fetch(getBackendUrl("/api/erp/fees/structure"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to save fee structure.");
  }
  return response.json();
}

export async function recordFeePayment(payload: {
  admissionNo: string;
  amount: number;
  feeHead: string;
  paymentMode: string;
  date: string;
  remarks?: string;
}): Promise<{ ok: boolean; payment: ErpFeePayment; ledger: ErpStudentFeeLedger }> {
  const response = await fetch(getBackendUrl("/api/erp/fees/payment"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to record fee payment.");
  }
  return response.json();
}

export async function updateFeePayment(
  admissionNo: string,
  receiptNo: string,
  payload: {
    amount: number;
    feeHead: string;
    paymentMode: string;
    date: string;
    remarks?: string;
  }
): Promise<{ ok: boolean; payment: ErpFeePayment; ledger: ErpStudentFeeLedger }> {
  const response = await fetch(
    getBackendUrl(
      `/api/erp/fees/payment/${encodeURIComponent(admissionNo)}/${encodeURIComponent(receiptNo)}`
    ),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to update fee receipt.");
  }
  return response.json();
}

export async function deleteFeePayment(
  admissionNo: string,
  receiptNo: string
): Promise<{ ok: boolean; ledger: ErpStudentFeeLedger }> {
  const response = await fetch(
    getBackendUrl(
      `/api/erp/fees/payment/${encodeURIComponent(admissionNo)}/${encodeURIComponent(receiptNo)}`
    ),
    {
      method: "DELETE",
      headers: getErpAuthHeaders(),
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to delete fee receipt.");
  }
  return response.json();
}

export async function fetchStudentFees(
  admissionNo: string
): Promise<ErpStudentFeesResponse> {
  const response = await fetch(
    getBackendUrl(`/api/erp/fees/student/${encodeURIComponent(admissionNo)}?_t=${Date.now()}`),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load student fees.");
  }
  return response.json();
}

// --- Phase 3B: LEAP-Style Exam Marks & Student Progress Card ---

export const BASE_EXAM_SUBJECTS = [
  "Telugu",
  "Hindi",
  "English",
  "Mathematics",
  "Physics",
  "Biology",
  "Social Studies",
  "Computer",
] as const;

export const IIT_ELIGIBLE_CLASSES = new Set([
  "Class 6",
  "Class 7",
  "Class 8",
  "Class 9",
]);

export interface ExamSubjectScheme {
  examMax: number;
  internalMax: number;
  totalMax: number;
  hasInternals: boolean;
}

export function isIitEligible(grade?: string, section?: string): boolean {
  return (
    IIT_ELIGIBLE_CLASSES.has(String(grade || "").trim()) &&
    String(section || "").trim().toUpperCase() === "D"
  );
}

export function getSubjectsForClassSection(
  grade: string,
  section: string
): string[] {
  return isIitEligible(grade, section)
    ? [...BASE_EXAM_SUBJECTS, "IIT"]
    : [...BASE_EXAM_SUBJECTS];
}

export function getSubjectMarksScheme(
  examName: string,
  subject: string
): ExamSubjectScheme {
  const isFa = String(examName || "").trim().toUpperCase().startsWith("FA");
  const subj = String(subject || "").trim();

  if (subj === "IIT") {
    return {
      examMax: 75,
      internalMax: 0,
      totalMax: 75,
      hasInternals: false,
    };
  }

  if (isFa) {
    return {
      examMax: 25,
      internalMax: 0,
      totalMax: 25,
      hasInternals: false,
    };
  }

  if (subj === "Physics" || subj === "Biology") {
    return {
      examMax: 40,
      internalMax: 10,
      totalMax: 50,
      hasInternals: true,
    };
  }

  return {
    examMax: 80,
    internalMax: 20,
    totalMax: 100,
    hasInternals: true,
  };
}

export interface ErpSubjectMarkStudent {
  admissionNo: string;
  rollNo: string;
  studentName: string;
  examScore: number | null;
  internalScore: number | null;
  score: number | null;
  absent: boolean;
}

export interface ErpSubjectMarksResponse {
  examName: string;
  grade: string;
  section: string;
  subject: string;
  examMax: number;
  internalMax: number;
  maxMarks: number;
  hasInternals: boolean;
  alreadyEntered: boolean;
  enteredByName: string;
  updatedAt: string;
  students: ErpSubjectMarkStudent[];
}

export interface ErpProgressSubjectRow {
  subject: string;
  examMax: number;
  internalMax: number;
  maxMarks: number;
  hasInternals: boolean;
  examScore: number | null;
  internalScore: number | null;
  score: number | null;
  absent: boolean;
  percentage: number;
  grade: string;
  passed: boolean;
}

export interface ErpProgressExamCard {
  examName: string;
  subjects: ErpProgressSubjectRow[];
  totalObtained: number;
  totalMax: number;
  percentage: number;
  overallGrade: string;
  resultStatus: "PASS" | "NEEDS IMPROVEMENT" | "PENDING";
}

export interface ErpStudentProgressResponse {
  student: {
    admissionNo: string;
    studentName: string;
    grade: string;
    section: string;
    rollNo: string;
    guardianName?: string;
    phone?: string;
  };
  selectedExam: string;
  availableExams: string[];
  exams: ErpProgressExamCard[];
}

export async function fetchSubjectMarks(
  examName: string,
  grade: string,
  section: string,
  subject: string
): Promise<ErpSubjectMarksResponse> {
  const qs = new URLSearchParams({
    examName,
    grade,
    section,
    subject,
    _t: String(Date.now()),
  });
  const response = await fetch(getBackendUrl(`/api/erp/exams/marks?${qs.toString()}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to load subject marks.");
  }
  return response.json();
}

export async function saveSubjectMarks(payload: {
  examName: string;
  grade: string;
  section: string;
  subject: string;
  entries: Array<{
    admissionNo: string;
    examScore: number | null;
    internalScore: number | null;
    score: number | null;
    absent: boolean;
  }>;
}): Promise<{ ok: boolean; savedCount: number }> {
  const response = await fetch(getBackendUrl("/api/erp/exams/marks"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to save subject marks.");
  }
  return response.json();
}

export async function fetchStudentProgressCard(
  admissionNo: string,
  examName?: string
): Promise<ErpStudentProgressResponse> {
  const qs = new URLSearchParams({ _t: String(Date.now()) });
  if (examName) qs.set("examName", examName);
  const response = await fetch(
    getBackendUrl(
      `/api/erp/exams/progress/${encodeURIComponent(admissionNo)}?${qs.toString()}`
    ),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load progress card.");
  }
  return response.json();
}

// --- Student-Wise All-Subjects Marks Entry ---

export interface ErpStudentSubjectEntry {
  subject: string;
  examMax: number;
  internalMax: number;
  maxMarks: number;
  hasInternals: boolean;
  alreadyEntered: boolean;
  examScore: number | null;
  internalScore: number | null;
  score: number | null;
  absent: boolean;
}

export interface ErpStudentMarksResponse {
  examName: string;
  grade: string;
  section: string;
  student: {
    admissionNo: string;
    rollNo: string;
    studentName: string;
  };
  subjects: ErpStudentSubjectEntry[];
}

export async function fetchStudentAllSubjectMarks(
  examName: string,
  grade: string,
  section: string,
  admissionNo: string
): Promise<ErpStudentMarksResponse> {
  const qs = new URLSearchParams({
    examName,
    grade,
    section,
    admissionNo,
    _t: String(Date.now()),
  });
  const response = await fetch(
    getBackendUrl(`/api/erp/exams/student-marks?${qs.toString()}`),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load student marks.");
  }
  return response.json();
}

export async function saveStudentAllSubjectMarks(payload: {
  examName: string;
  grade: string;
  section: string;
  admissionNo: string;
  entries: Array<{
    subject: string;
    examScore: number | null;
    internalScore: number | null;
    score: number | null;
    absent: boolean;
  }>;
}): Promise<{ ok: boolean; savedCount: number; clearedCount?: number }> {
  const response = await fetch(getBackendUrl("/api/erp/exams/student-marks"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to save student marks.");
  }
  return response.json();
}

// --- Principal-Only Teacher Login Management (erp_teachers) ---

export interface ErpTeacher {
  id: string;
  username: string;
  password: string;
  name: string;
  title: string;
  assignedGrade: string;
  assignedSection: string;
  status: "Active" | "Inactive" | string;
  createdAt?: string;
  updatedAt?: string;
}

export async function fetchErpTeachers(): Promise<ErpTeacher[]> {
  const response = await fetch(
    getBackendUrl(`/api/erp/teachers?_t=${Date.now()}`),
    {
      method: "GET",
      headers: getErpAuthHeaders(),
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to load teacher accounts.");
  }
  const data = await response.json();
  return (data.teachers || []) as ErpTeacher[];
}

export async function createErpTeacher(payload: {
  username: string;
  password: string;
  name: string;
  title?: string;
  assignedGrade?: string;
  assignedSection?: string;
  status?: "Active" | "Inactive";
}): Promise<ErpTeacher> {
  const response = await fetch(getBackendUrl("/api/erp/teachers"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to create teacher login.");
  }
  const data = await response.json();
  return data.teacher as ErpTeacher;
}

export async function updateErpTeacher(
  username: string,
  payload: {
    password?: string;
    name?: string;
    title?: string;
    assignedGrade?: string;
    assignedSection?: string;
    status?: "Active" | "Inactive";
  }
): Promise<ErpTeacher> {
  const response = await fetch(
    getBackendUrl(`/api/erp/teachers/${encodeURIComponent(username)}`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to update teacher login.");
  }
  const data = await response.json();
  return data.teacher as ErpTeacher;
}

export async function deleteErpTeacher(username: string): Promise<{ deleted: boolean }> {
  const response = await fetch(
    getBackendUrl(`/api/erp/teachers/${encodeURIComponent(username)}`),
    {
      method: "DELETE",
      headers: getErpAuthHeaders(),
    }
  );
  if (!response.ok) {
    throw await parseError(response, "Failed to delete teacher login.");
  }
  return response.json();
}

// --- Draft Auto-Save & School Contact Config ---

function localDraftKey(username: string, module: string, scopeKey: string): string {
  return `vbhs_erp_draft::${username.trim().toLowerCase()}::${module}::${scopeKey}`;
}

export function getLocalErpDraft<T = Record<string, unknown>>(
  username: string,
  module: "attendance" | "marks",
  scopeKey: string
): { data: T; updatedAt: string } | null {
  try {
    if (typeof localStorage === "undefined" || !username) return null;
    const raw = localStorage.getItem(localDraftKey(username, module, scopeKey));
    if (!raw) return null;
    return JSON.parse(raw) as { data: T; updatedAt: string };
  } catch {
    return null;
  }
}

export function saveLocalErpDraft(
  username: string,
  module: "attendance" | "marks",
  scopeKey: string,
  data: Record<string, unknown>
): void {
  try {
    if (typeof localStorage === "undefined" || !username) return;
    localStorage.setItem(
      localDraftKey(username, module, scopeKey),
      JSON.stringify({ data, updatedAt: new Date().toISOString() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalErpDraft(
  username: string,
  module: "attendance" | "marks",
  scopeKey: string
): void {
  try {
    if (typeof localStorage === "undefined" || !username) return;
    localStorage.removeItem(localDraftKey(username, module, scopeKey));
  } catch {
    // Ignore storage errors
  }
}

export async function fetchErpDraft<T = Record<string, unknown>>(
  module: "attendance" | "marks",
  scopeKey: string
): Promise<{ data: T; updatedAt?: string } | null> {
  const qs = new URLSearchParams({
    module,
    scopeKey,
    _t: String(Date.now()),
  });
  const response = await fetch(getBackendUrl(`/api/erp/drafts?${qs.toString()}`), {
    method: "GET",
    headers: getErpAuthHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to load draft.");
  }
  const body = await response.json();
  if (!body?.draft?.data) return null;
  return { data: body.draft.data as T, updatedAt: body.draft.updatedAt };
}

export async function saveErpDraft(
  module: "attendance" | "marks",
  scopeKey: string,
  data: Record<string, unknown>
): Promise<void> {
  const response = await fetch(getBackendUrl("/api/erp/drafts"), {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify({ module, scopeKey, data }),
  });
  if (!response.ok) {
    throw await parseError(response, "Failed to save draft.");
  }
}

export async function fetchSchoolContactPhone(): Promise<string> {
  for (const path of ["/api/site-config", "/api/settings"]) {
    try {
      const res = await fetch(getBackendUrl(`${path}?_t=${Date.now()}`), {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) continue;
      const data = await res.json();
      const phone = String(data?.schoolPhone || data?.phone || "").trim();
      if (phone) return phone;
    } catch {
      // Try next endpoint
    }
  }
  return "";
}

// --- Floating ERP AI Command & Data Assistant ---

export const ERP_DATA_UPDATED_EVENT = "erp-data-updated";

export interface ErpAiHistoryItem {
  role: "user" | "assistant";
  text: string;
  options?: string[];
}

export interface ErpAiHighlight {
  label: string;
  value: string;
}

export interface ErpAiChange {
  field: string;
  before: string;
  after: string;
}

export interface ErpAiWhatsappAlert {
  admissionNo: string;
  studentName: string;
  guardianName: string;
  phone: string;
  waPhone: string;
  hasPhone: boolean;
  message: string;
  waUrl: string;
}

export interface ErpAiAnswerResponse {
  type: "answer";
  reply: string;
  highlights: ErpAiHighlight[];
  columns: string[];
  rows: string[][];
  suggested_followups: string[];
  phone_sync_preview?: ErpAiScanPreviewResponse;
}

export interface ErpAiClarifyResponse {
  type: "clarify";
  reply: string;
  options?: string[];
  highlights?: ErpAiHighlight[];
  columns?: string[];
  rows?: string[][];
  suggested_followups?: string[];
}

export interface ErpAiActionPreviewResponse {
  type: "action_preview";
  reply: string;
  action_id: string;
  action_type: string;
  summary: string;
  scopeBadge?: string;
  isDestructive?: boolean;
  affectedItems?: string[];
  changes: ErpAiChange[];
  payload: Record<string, unknown>;
  whatsapp_alerts?: ErpAiWhatsappAlert[];
}

export interface ErpAiScanRow {
  rowId: string;
  rollNo: string;
  rawName: string;
  admissionNo: string;
  studentName: string;
  grade: string;
  section: string;
  matched: boolean;
  field?: string;
  beforeValue?: string;
  value: string;
  absent: boolean;
  confidence: "high" | "medium" | "low";
  needsReview: boolean;
  note: string;
  included: boolean;
}

export interface ErpAiScanRosterOption {
  admissionNo: string;
  rollNo: string;
  studentName: string;
  grade: string;
  section: string;
}

export interface ErpAiScanPreviewResponse {
  type: "scan_preview";
  reply: string;
  action_id: string;
  mode: "attendance" | "marks" | "update_students_scan";
  action_type: "mark_attendance" | "update_marks" | "update_students";
  grade: string;
  section: string;
  date: string;
  examName: string;
  subject: string;
  maxMarks: number;
  matchedCount: number;
  totalRows: number;
  lowConfidenceCount: number;
  rosterOptions: ErpAiScanRosterOption[];
  rows: ErpAiScanRow[];
  notes?: string;
  holidayWarning?: string;
}

export type ErpAiAssistantResponse =
  | ErpAiAnswerResponse
  | ErpAiActionPreviewResponse
  | ErpAiClarifyResponse
  | ErpAiScanPreviewResponse;

export type ErpAiVoiceResponse = (
  | ErpAiAnswerResponse
  | ErpAiActionPreviewResponse
  | ErpAiClarifyResponse
) & {
  transcript: string;
};

export interface ErpAiConfirmResponse {
  ok: boolean;
  message: string;
  refresh_targets: string[];
  whatsapp_alerts?: ErpAiWhatsappAlert[];
}

export async function sendErpAiMessage(
  message: string,
  history: ErpAiHistoryItem[] = []
): Promise<ErpAiAssistantResponse> {
  const response = await fetch(getBackendUrl("/api/erp/ai-assistant"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify({ message, history }),
  });

  if (!response.ok) {
    throw await parseError(response, "Could not reach the ERP AI Assistant.");
  }

  return response.json();
}

export async function scanErpAiRegister(payload: {
  imageBlob: Blob;
  fileName?: string;
  hint?: string;
  class_name?: string;
  section?: string;
  exam_type?: string;
  subject?: string;
  date?: string;
}): Promise<ErpAiAssistantResponse> {
  const formData = new FormData();
  formData.append("image", payload.imageBlob, payload.fileName || "register.jpg");
  if (payload.hint?.trim()) formData.append("hint", payload.hint.trim());
  if (payload.class_name?.trim()) formData.append("class_name", payload.class_name.trim());
  if (payload.section?.trim()) formData.append("section", payload.section.trim());
  if (payload.exam_type?.trim()) formData.append("exam_type", payload.exam_type.trim());
  if (payload.subject?.trim()) formData.append("subject", payload.subject.trim());
  if (payload.date?.trim()) formData.append("date", payload.date.trim());

  const response = await fetch(getBackendUrl("/api/erp/ai-assistant/scan-register"), {
    method: "POST",
    headers: getErpAuthHeaders(),
    body: formData,
  });

  if (!response.ok) {
    throw await parseError(response, "Could not scan the register photo.");
  }

  return response.json();
}

export async function sendErpAiVoice(payload: {
  audioBlob: Blob;
  mimeType?: string;
  history?: ErpAiHistoryItem[];
}): Promise<ErpAiVoiceResponse> {
  const formData = new FormData();
  const ext = (payload.mimeType || "").includes("mp4") ? "m4a" : "webm";
  formData.append("audio", payload.audioBlob, `voice.${ext}`);
  if (payload.mimeType) formData.append("mimeType", payload.mimeType);
  if (payload.history && payload.history.length > 0) {
    formData.append("history", JSON.stringify(payload.history));
  }

  const response = await fetch(getBackendUrl("/api/erp/ai-assistant/voice"), {
    method: "POST",
    headers: getErpAuthHeaders(),
    body: formData,
  });

  if (!response.ok) {
    throw await parseError(response, "Could not process the voice recording.");
  }

  return response.json();
}

export async function confirmErpAiAction(payload: {
  action_id?: string;
  action_type: string;
  payload: Record<string, unknown>;
  source?: string;
}): Promise<ErpAiConfirmResponse> {
  const response = await fetch(getBackendUrl("/api/erp/ai-assistant/confirm"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getErpAuthHeaders() },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseError(response, "Failed to confirm AI update.");
  }

  return response.json();
}

export function dispatchErpDataUpdated(targets: string[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(ERP_DATA_UPDATED_EVENT, { detail: targets })
  );
}

export function subscribeErpDataUpdated(
  watchTargets: string[],
  onMatch: () => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const watchSet = new Set(watchTargets.map((t) => t.toLowerCase()));
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<unknown>;
    const detail = customEvent.detail;
    if (!Array.isArray(detail) || detail.length === 0) {
      onMatch();
      return;
    }
    const matched = detail.some((item) =>
      watchSet.has(String(item || "").toLowerCase())
    );
    if (matched) {
      onMatch();
    }
  };
  window.addEventListener(ERP_DATA_UPDATED_EVENT, handler);
  return () => window.removeEventListener(ERP_DATA_UPDATED_EVENT, handler);
}
