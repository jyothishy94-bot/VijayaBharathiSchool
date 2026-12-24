import React, { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  IndianRupee,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Receipt,
  Save,
  Search,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { ErpConfirmModal } from "@/components/ErpConfirmModal";
import { ErpLayout } from "@/components/ErpLayout";
import { ErpSelect } from "@/components/ErpSelect";
import { FeeReceiptModal, ReceiptStudentInfo } from "@/components/FeeReceiptModal";
import { useToast } from "@/hooks/use-toast";
import {
  ErpFeePayment,
  ErpStudentFeeLedger,
  ErpUser,
  deleteFeePayment,
  fetchClassFees,
  getStoredErpToken,
  getStoredErpUser,
  isIitEligible,
  recordFeePayment,
  saveFeeStructure,
  subscribeErpDataUpdated,
  updateFeePayment,
} from "@/lib/erpApi";

const CLASS_OPTIONS = [
  "All",
  "LKG",
  "UKG",
  "Class 1",
  "Class 2",
  "Class 3",
  "Class 4",
  "Class 5",
  "Class 6",
  "Class 7",
  "Class 8",
  "Class 9",
  "Class 10",
];

const BASE_FEE_HEAD_OPTIONS = [
  "Tuition Fee",
  "Term 1 Fee",
  "Term 2 Fee",
  "Term 3 Fee",
  "Transport Fee",
  "Exam Fee",
  "Books & Uniform",
  "Other",
];

function getFeeHeadOptions(grade?: string, section?: string): string[] {
  if (isIitEligible(grade, section)) {
    return [
      "Tuition Fee",
      "IIT Fee",
      "Term 1 Fee",
      "Term 2 Fee",
      "Term 3 Fee",
      "Transport Fee",
      "Exam Fee",
      "Books & Uniform",
      "Other",
    ];
  }
  return BASE_FEE_HEAD_OPTIONS;
}

const PAYMENT_MODE_OPTIONS = ["Cash", "UPI", "Bank Transfer", "Cheque"];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatINR(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default function ErpFees() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [user] = useState<ErpUser | null>(() => getStoredErpUser());

  const isTeacher = user?.role === "teacher";
  const teacherGrade = isTeacher ? String(user?.assignedGrade || "").trim() : "";
  const teacherSection = isTeacher
    ? String(user?.assignedSection || "").trim().toUpperCase()
    : "";
  const isUnassignedTeacher = Boolean(
    isTeacher && (!teacherGrade || !teacherSection)
  );
  const teacherHasAllGrades = isTeacher && teacherGrade.toUpperCase() === "ALL";
  const teacherHasAllSections = isTeacher && teacherSection === "ALL";
  const isGradeLocked = isTeacher && !teacherHasAllGrades;
  const isSectionLocked = isTeacher && !teacherHasAllSections;

  const [grade, setGrade] = useState<string>(
    isTeacher ? (teacherHasAllGrades ? "All" : teacherGrade) : "All"
  );
  const [section, setSection] = useState<string>(
    isTeacher ? (teacherHasAllSections ? "All" : teacherSection) : "All"
  );
  const effectiveGrade = isGradeLocked ? teacherGrade : grade;
  const effectiveSection = isSectionLocked ? teacherSection : section;
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [students, setStudents] = useState<ErpStudentFeeLedger[]>([]);
  const [totals, setTotals] = useState({
    totalExpected: 0,
    totalCollected: 0,
    totalPending: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");

  // Set Fee Structure modal state (Principal)
  const [showStructureModal, setShowStructureModal] = useState<boolean>(false);
  const [structureMode, setStructureMode] = useState<"class" | "student">("class");
  const [structureGrade, setStructureGrade] = useState<string>("Class 9");
  const [structureSection, setStructureSection] = useState<string>("All");
  const [structureAdmNo, setStructureAdmNo] = useState<string>("");
  const [structureStudentName, setStructureStudentName] = useState<string>("");
  const [structureStudentIsIit, setStructureStudentIsIit] = useState<boolean>(false);
  const [structureTotalFee, setStructureTotalFee] = useState<string>("");
  const [structureIitFee, setStructureIitFee] = useState<string>("0");
  const [structureConcession, setStructureConcession] = useState<string>("0");
  const [savingStructure, setSavingStructure] = useState<boolean>(false);

  // Collect Fee modal state (Principal)
  const [collectTarget, setCollectTarget] = useState<ErpStudentFeeLedger | null>(null);
  const [payAmount, setPayAmount] = useState<string>("");
  const [payFeeHead, setPayFeeHead] = useState<string>("Tuition Fee");
  const [payMode, setPayMode] = useState<string>("Cash");
  const [payDate, setPayDate] = useState<string>(() => getTodayIso());
  const [payRemarks, setPayRemarks] = useState<string>("");
  const [savingPayment, setSavingPayment] = useState<boolean>(false);

  // Student Receipts list modal
  const [receiptsListTarget, setReceiptsListTarget] =
    useState<ErpStudentFeeLedger | null>(null);

  // Edit / Delete Receipt state (Principal only)
  const [editReceiptTarget, setEditReceiptTarget] = useState<{
    student: ErpStudentFeeLedger;
    payment: ErpFeePayment;
  } | null>(null);
  const [editAmount, setEditAmount] = useState<string>("");
  const [editFeeHead, setEditFeeHead] = useState<string>("Tuition Fee");
  const [editMode, setEditMode] = useState<string>("Cash");
  const [editDate, setEditDate] = useState<string>(() => getTodayIso());
  const [editRemarks, setEditRemarks] = useState<string>("");
  const [savingEditReceipt, setSavingEditReceipt] = useState<boolean>(false);

  const [deleteReceiptTarget, setDeleteReceiptTarget] = useState<{
    student: ErpStudentFeeLedger;
    payment: ErpFeePayment;
  } | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState<boolean>(false);
  const [confirmAction, setConfirmAction] = useState<
    null | "structure" | "collect" | "editReceipt"
  >(null);

  // Printable Receipt Modal
  const [receiptModalState, setReceiptModalState] = useState<{
    isOpen: boolean;
    payment: ErpFeePayment | null;
    student: ReceiptStudentInfo | null;
    isIit: boolean;
    totalFee: number;
    iitFee: number;
    concession: number;
    netFee: number;
    paidAmount: number;
    balanceDue: number;
    regularPaid: number;
    regularBalanceDue: number;
    iitPaid: number;
    iitBalanceDue: number;
  }>({
    isOpen: false,
    payment: null,
    student: null,
    isIit: false,
    totalFee: 0,
    iitFee: 0,
    concession: 0,
    netFee: 0,
    paidAmount: 0,
    balanceDue: 0,
    regularPaid: 0,
    regularBalanceDue: 0,
    iitPaid: 0,
    iitBalanceDue: 0,
  });

  useEffect(() => {
    if (!getStoredErpToken() || !user) {
      setLocation("/");
      return;
    }
    if (user.role === "parent") {
      setLocation("/fees-view");
    }
  }, [user, setLocation]);

  const loadFees = useCallback(async () => {
    if (isUnassignedTeacher) {
      setStudents([]);
      setTotals({ totalExpected: 0, totalCollected: 0, totalPending: 0 });
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg("");
    try {
      const data = await fetchClassFees(
        effectiveGrade,
        effectiveSection,
        searchQuery
      );
      setStudents(data.students);
      setTotals(data.totals);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load fee ledgers."
      );
    } finally {
      setIsLoading(false);
    }
  }, [effectiveGrade, effectiveSection, searchQuery, isUnassignedTeacher]);

  useEffect(() => {
    if (user && user.role !== "parent") {
      loadFees();
    }
  }, [user, loadFees]);

  useEffect(() => {
    if (!user || user.role === "parent") return;
    return subscribeErpDataUpdated(["fees", "students"], () => {
      void loadFees();
    });
  }, [user, loadFees]);

  if (!user || user.role === "parent") return null;

  const isPrincipal = user.role === "principal";
  const canCollectFees = isPrincipal;

  const openClassStructureModal = () => {
    setStructureMode("class");
    setStructureGrade(grade !== "All" ? grade : "Class 9");
    setStructureSection(section);
    setStructureAdmNo("");
    setStructureStudentName("");
    setStructureStudentIsIit(false);
    setStructureTotalFee("");
    setStructureIitFee("0");
    setStructureConcession("0");
    setShowStructureModal(true);
  };

  const openStudentStructureModal = (stu: ErpStudentFeeLedger) => {
    const stuIit = isIitEligible(stu.grade, stu.section);
    setStructureMode("student");
    setStructureAdmNo(stu.admissionNo);
    setStructureStudentName(stu.studentName);
    setStructureStudentIsIit(stuIit);
    setStructureTotalFee(stu.totalFee > 0 ? String(stu.totalFee) : "");
    setStructureIitFee(stuIit && stu.iitFee > 0 ? String(stu.iitFee) : "0");
    setStructureConcession(String(stu.concession || 0));
    setShowStructureModal(true);
  };

  const showStructureIitField =
    structureMode === "student"
      ? structureStudentIsIit
      : isIitEligible(structureGrade, structureSection);

  const previewSchoolNum = Math.max(0, Number(structureTotalFee || 0) || 0);
  const previewIitNum = showStructureIitField
    ? Math.max(0, Number(structureIitFee || 0) || 0)
    : 0;
  const previewConcessionNum = Math.max(0, Number(structureConcession || 0) || 0);
  const previewNetTotal = Math.max(
    0,
    previewSchoolNum + previewIitNum - previewConcessionNum
  );

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalNum = Number(structureTotalFee);
    const iitNum = showStructureIitField ? Number(structureIitFee || 0) : 0;
    const concessionNum = Number(structureConcession || 0);
    if (Number.isNaN(totalNum) || totalNum < 0) {
      toast({
        title: "Invalid School Fee",
        description: "Enter a valid non-negative school fee amount.",
        variant: "destructive",
      });
      return;
    }
    if (Number.isNaN(iitNum) || iitNum < 0) {
      toast({
        title: "Invalid IIT Fee",
        description: "Enter a valid non-negative IIT fee amount.",
        variant: "destructive",
      });
      return;
    }
    if (Number.isNaN(concessionNum) || concessionNum < 0) {
      toast({
        title: "Invalid Concession",
        description: "Enter a valid non-negative concession amount.",
        variant: "destructive",
      });
      return;
    }

    setSavingStructure(true);
    try {
      const res = await saveFeeStructure(
        structureMode === "class"
          ? {
              applyToClass: true,
              grade: structureGrade,
              section: structureSection,
              totalFee: totalNum,
              iitFee: iitNum,
              concession: concessionNum,
            }
          : {
              applyToClass: false,
              admissionNo: structureAdmNo,
              totalFee: totalNum,
              iitFee: iitNum,
              concession: concessionNum,
            }
      );
      setShowStructureModal(false);
      toast({
        title: "Fee Structure Updated",
        description: `Saved fee structure for ${res.updatedCount} student(s).`,
      });
      await loadFees();
    } catch (err) {
      toast({
        title: "Save Failed",
        description:
          err instanceof Error ? err.message : "Could not update fee structure.",
        variant: "destructive",
      });
    } finally {
      setSavingStructure(false);
    }
  };

  const openCollectModal = (stu: ErpStudentFeeLedger) => {
    setCollectTarget(stu);
    setPayAmount(stu.balanceDue > 0 ? String(stu.balanceDue) : "");
    setPayFeeHead("Tuition Fee");
    setPayMode("Cash");
    setPayDate(getTodayIso());
    setPayRemarks("");
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    const amt = Number(payAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Payment amount must be greater than ₹0.",
        variant: "destructive",
      });
      return;
    }
    if (!payDate) {
      toast({
        title: "Date Required",
        description: "Select a valid payment date.",
        variant: "destructive",
      });
      return;
    }

    setSavingPayment(true);
    try {
      const res = await recordFeePayment({
        admissionNo: collectTarget.admissionNo,
        amount: amt,
        feeHead: payFeeHead,
        paymentMode: payMode,
        date: payDate,
        remarks: payRemarks.trim(),
      });
      setCollectTarget(null);
      toast({
        title: "Fee Payment Recorded",
        description: `Receipt ${res.payment.receiptNo} generated for ${res.ledger.studentName}.`,
      });
      await loadFees();

      setReceiptModalState({
        isOpen: true,
        payment: res.payment,
        student: {
          admissionNo: res.ledger.admissionNo,
          studentName: res.ledger.studentName,
          grade: res.ledger.grade,
          section: res.ledger.section,
          rollNo: res.ledger.rollNo,
          guardianName: res.ledger.guardianName,
          isIit: res.ledger.isIit,
        },
        isIit: res.ledger.isIit,
        totalFee: res.ledger.totalFee,
        iitFee: res.ledger.iitFee,
        concession: res.ledger.concession,
        netFee: res.ledger.netFee,
        paidAmount: res.ledger.paidAmount,
        balanceDue: res.ledger.balanceDue,
        regularPaid: res.ledger.regularPaid,
        regularBalanceDue: res.ledger.regularBalanceDue,
        iitPaid: res.ledger.iitPaid,
        iitBalanceDue: res.ledger.iitBalanceDue,
      });
    } catch (err) {
      toast({
        title: "Payment Failed",
        description:
          err instanceof Error ? err.message : "Could not record fee payment.",
        variant: "destructive",
      });
    } finally {
      setSavingPayment(false);
    }
  };

  const openSingleReceipt = (stu: ErpStudentFeeLedger, payment: ErpFeePayment) => {
    setReceiptsListTarget(null);
    setReceiptModalState({
      isOpen: true,
      payment,
      student: {
        admissionNo: stu.admissionNo,
        studentName: stu.studentName,
        grade: stu.grade,
        section: stu.section,
        rollNo: stu.rollNo,
        guardianName: stu.guardianName,
        isIit: stu.isIit,
      },
      isIit: stu.isIit,
      totalFee: stu.totalFee,
      iitFee: stu.iitFee,
      concession: stu.concession,
      netFee: stu.netFee,
      paidAmount: stu.paidAmount,
      balanceDue: stu.balanceDue,
      regularPaid: stu.regularPaid,
      regularBalanceDue: stu.regularBalanceDue,
      iitPaid: stu.iitPaid,
      iitBalanceDue: stu.iitBalanceDue,
    });
  };

  const openEditReceiptModal = (stu: ErpStudentFeeLedger, payment: ErpFeePayment) => {
    setEditReceiptTarget({ student: stu, payment });
    setEditAmount(String(payment.amount ?? ""));
    setEditFeeHead(payment.feeHead || "Tuition Fee");
    setEditMode(payment.paymentMode || "Cash");
    setEditDate(payment.date || getTodayIso());
    setEditRemarks(payment.remarks || "");
  };

  const handleSaveEditedReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editReceiptTarget) return;
    const amt = Number(editAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Payment amount must be greater than ₹0.",
        variant: "destructive",
      });
      return;
    }
    if (!editDate) {
      toast({
        title: "Date Required",
        description: "Select a valid payment date.",
        variant: "destructive",
      });
      return;
    }

    setSavingEditReceipt(true);
    try {
      const res = await updateFeePayment(
        editReceiptTarget.student.admissionNo,
        editReceiptTarget.payment.receiptNo,
        {
          amount: amt,
          feeHead: editFeeHead,
          paymentMode: editMode,
          date: editDate,
          remarks: editRemarks.trim(),
        }
      );

      if (
        receiptsListTarget &&
        receiptsListTarget.admissionNo === res.ledger.admissionNo
      ) {
        setReceiptsListTarget(res.ledger);
      }

      if (
        receiptModalState.isOpen &&
        receiptModalState.student?.admissionNo === res.ledger.admissionNo
      ) {
        setReceiptModalState((prev) => ({
          ...prev,
          payment:
            prev.payment?.receiptNo === res.payment.receiptNo
              ? res.payment
              : prev.payment,
          isIit: res.ledger.isIit,
          totalFee: res.ledger.totalFee,
          iitFee: res.ledger.iitFee,
          concession: res.ledger.concession,
          netFee: res.ledger.netFee,
          paidAmount: res.ledger.paidAmount,
          balanceDue: res.ledger.balanceDue,
          regularPaid: res.ledger.regularPaid,
          regularBalanceDue: res.ledger.regularBalanceDue,
          iitPaid: res.ledger.iitPaid,
          iitBalanceDue: res.ledger.iitBalanceDue,
        }));
      }

      setEditReceiptTarget(null);
      toast({
        title: "Receipt Updated",
        description: `Updated ${res.payment.receiptNo} to ${formatINR(res.payment.amount)}.`,
      });
      await loadFees();
    } catch (err) {
      toast({
        title: "Update Failed",
        description:
          err instanceof Error ? err.message : "Could not update fee receipt.",
        variant: "destructive",
      });
    } finally {
      setSavingEditReceipt(false);
    }
  };

  const handleConfirmDeleteReceipt = async () => {
    if (!deleteReceiptTarget) return;
    const { student, payment } = deleteReceiptTarget;
    setDeletingReceipt(true);
    try {
      const res = await deleteFeePayment(student.admissionNo, payment.receiptNo);

      if (
        receiptsListTarget &&
        receiptsListTarget.admissionNo === res.ledger.admissionNo
      ) {
        setReceiptsListTarget(res.ledger);
      }

      if (
        receiptModalState.isOpen &&
        receiptModalState.student?.admissionNo === res.ledger.admissionNo
      ) {
        if (receiptModalState.payment?.receiptNo === payment.receiptNo) {
          setReceiptModalState((prev) => ({ ...prev, isOpen: false }));
        } else {
          setReceiptModalState((prev) => ({
            ...prev,
            isIit: res.ledger.isIit,
            totalFee: res.ledger.totalFee,
            iitFee: res.ledger.iitFee,
            concession: res.ledger.concession,
            netFee: res.ledger.netFee,
            paidAmount: res.ledger.paidAmount,
            balanceDue: res.ledger.balanceDue,
            regularPaid: res.ledger.regularPaid,
            regularBalanceDue: res.ledger.regularBalanceDue,
            iitPaid: res.ledger.iitPaid,
            iitBalanceDue: res.ledger.iitBalanceDue,
          }));
        }
      }

      setDeleteReceiptTarget(null);
      toast({
        title: "Receipt Deleted",
        description: `Deleted receipt ${payment.receiptNo} (${formatINR(payment.amount)}).`,
      });
      await loadFees();
    } catch (err) {
      toast({
        title: "Delete Failed",
        description:
          err instanceof Error ? err.message : "Could not delete fee receipt.",
        variant: "destructive",
      });
    } finally {
      setDeletingReceipt(false);
    }
  };

  const getReceiptModalStudentLedger = (): ErpStudentFeeLedger | null => {
    const info = receiptModalState.student;
    if (!info) return null;
    const matched = students.find((s) => s.admissionNo === info.admissionNo);
    if (matched) return matched;
    return {
      admissionNo: info.admissionNo,
      rollNo: info.rollNo || "",
      studentName: info.studentName,
      grade: info.grade,
      section: info.section,
      guardianName: info.guardianName || "",
      isIit: receiptModalState.isIit,
      totalFee: receiptModalState.totalFee,
      iitFee: receiptModalState.iitFee,
      concession: receiptModalState.concession,
      netFee: receiptModalState.netFee,
      paidAmount: receiptModalState.paidAmount,
      balanceDue: receiptModalState.balanceDue,
      iitPaid: receiptModalState.iitPaid,
      iitBalanceDue: receiptModalState.iitBalanceDue,
      regularPaid: receiptModalState.regularPaid,
      regularBalanceDue: receiptModalState.regularBalanceDue,
      payments: receiptModalState.payment ? [receiptModalState.payment] : [],
    };
  };

  return (
    <ErpLayout user={user} title="Fee Ledger & Receipts" showBack>
      {isUnassignedTeacher ? (
        <div className="bg-[#FDF6EC] border border-amber-300 rounded-2xl p-6 text-center space-y-2.5 shadow-sm">
          <Lock className="w-9 h-9 text-amber-700 mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Class Assignment Required
          </p>
          <p className="text-xs text-slate-700 max-w-sm mx-auto leading-relaxed">
            No class and section assigned to your account yet. Please contact the Principal.
          </p>
        </div>
      ) : (
        <>
      {/* Top Totals Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm grid grid-cols-3 gap-2 text-center">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Total Expected
          </p>
          <p className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5">
            {formatINR(totals.totalExpected)}
          </p>
        </div>
        <div className="border-x border-slate-200">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
            Collected
          </p>
          <p className="text-sm sm:text-base font-extrabold text-emerald-700 mt-0.5">
            {formatINR(totals.totalCollected)}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
            Balance Due
          </p>
          <p className="text-sm sm:text-base font-extrabold text-rose-600 mt-0.5">
            {formatINR(totals.totalPending)}
          </p>
        </div>
      </div>

      {/* Filters + Set Fee Button */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5">
        {isTeacher && (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF6EC] border border-amber-200 text-[#244B3C] text-[11px] font-bold">
              <Lock className="w-3 h-3 text-amber-700" />
              Scope: {teacherHasAllGrades ? "All Classes" : teacherGrade} •{" "}
              {teacherHasAllSections ? "All Sections" : `Sec ${teacherSection}`}
            </span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Class
            </label>
            <ErpSelect
              label="Select Class"
              disabled={isGradeLocked}
              value={effectiveGrade}
              onChange={(val) => {
                if (!isGradeLocked) setGrade(val);
              }}
              options={
                isGradeLocked
                  ? [{ value: effectiveGrade, label: effectiveGrade }]
                  : CLASS_OPTIONS.map((cls) => ({
                      value: cls,
                      label: cls === "All" ? "All Classes" : cls,
                    }))
              }
              className="px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Section
            </label>
            <ErpSelect
              label="Select Section"
              disabled={isSectionLocked}
              value={effectiveSection}
              onChange={(val) => {
                if (!isSectionLocked) setSection(val);
              }}
              options={
                isSectionLocked
                  ? [
                      {
                        value: effectiveSection,
                        label: `Section ${effectiveSection}`,
                      },
                    ]
                  : ["All", "A", "B", "C", "D"].map((sec) => ({
                      value: sec,
                      label: sec === "All" ? "All Sections" : `Section ${sec}`,
                    }))
              }
              className="px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student name or admission no..."
              className="w-full pl-9 pr-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:border-[#244B3C]"
            />
          </div>
          {isPrincipal && (
            <button
              type="button"
              onClick={openClassStructureModal}
              className="px-3.5 py-2 rounded-xl bg-[#FDF6EC] border border-amber-300 text-[#244B3C] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-50 shrink-0"
            >
              <Settings2 className="w-4 h-4" />
              <span>Set Class / Student Fee</span>
            </button>
          )}
        </div>
      </div>

      {/* Student Ledgers List */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 flex items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#244B3C]" />
          <span className="text-xs font-medium">Loading fee ledgers...</span>
        </div>
      ) : errorMsg ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-900">No Active Students Found</p>
          <p className="text-xs text-slate-500">
            Add students in the Student Directory or adjust your class filters.
          </p>
        </div>
      ) : (
        <div className="space-y-3 pb-4">
          {students.map((stu) => {
            const stuIsIit = isIitEligible(stu.grade, stu.section);
            const effectiveIitFee = stuIsIit ? stu.iitFee || 0 : 0;
            const netFee =
              stu.netFee ??
              Math.max(0, stu.totalFee + effectiveIitFee - stu.concession);
            return (
              <div
                key={stu.admissionNo}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-[#E8E5EC] text-[#244B3C] font-mono text-[11px] font-bold">
                        {stu.admissionNo}
                      </span>
                      {stuIsIit && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          IIT
                        </span>
                      )}
                      <p className="font-bold text-sm text-slate-900 truncate">
                        {stu.studentName}
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {stu.grade} – Section {stu.section}
                      {stu.rollNo ? ` • Roll ${stu.rollNo}` : ""}
                      {stu.concession > 0
                        ? ` • Concession: ${formatINR(stu.concession)}`
                        : ""}
                    </p>
                  </div>
                  {isPrincipal && (
                    <button
                      type="button"
                      onClick={() => openStudentStructureModal(stu)}
                      className="text-[11px] font-bold text-[#244B3C] px-2.5 py-1 rounded-lg bg-[#FDF6EC] border border-amber-200 hover:bg-amber-50 shrink-0"
                    >
                      Edit Fee
                    </button>
                  )}
                </div>

                {/* Amounts Row */}
                <div className="grid grid-cols-3 gap-2 bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5 text-center text-xs">
                  <div>
                    <p className="text-[10px] text-slate-500 font-semibold">Total</p>
                    <p className="font-bold text-slate-900 mt-0.5">
                      {formatINR(netFee)}
                    </p>
                  </div>
                  <div className="border-x border-slate-200">
                    <p className="text-[10px] text-emerald-700 font-semibold">Paid</p>
                    <p className="font-bold text-emerald-700 mt-0.5">
                      {formatINR(stu.paidAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-rose-600 font-semibold">Due</p>
                    <p
                      className={`font-bold mt-0.5 ${
                        stu.balanceDue > 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {formatINR(stu.balanceDue)}
                    </p>
                  </div>
                </div>

                {stuIsIit && effectiveIitFee > 0 && (
                  <div className="px-3 py-2 rounded-xl bg-[#FDF6EC] border border-amber-200/80 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-700 font-medium">
                      School Fee: <strong className="text-slate-900">{formatINR(stu.totalFee)}</strong> • IIT Fee:{" "}
                      <strong className="text-amber-800">{formatINR(effectiveIitFee)}</strong>
                    </span>
                    <span
                      className={`font-bold shrink-0 ${
                        stu.iitBalanceDue > 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      IIT Due: {formatINR(stu.iitBalanceDue)}
                    </span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2">
                  {canCollectFees && (
                    <button
                      type="button"
                      onClick={() => openCollectModal(stu)}
                      className="flex-1 py-2 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Collect Fee</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReceiptsListTarget(stu)}
                    className="flex-1 py-2 px-3 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50"
                  >
                    <Receipt className="w-3.5 h-3.5 text-[#244B3C]" />
                    <span>Receipts ({stu.payments.length})</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal 1: Set Class / Student Fee Structure */}
      {isPrincipal && showStructureModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between">
              <h3 className="font-serif font-bold text-sm">
                {structureMode === "class"
                  ? "Set Class Fee Structure"
                  : `Set Fee: ${structureStudentName}`}
              </h3>
              <button
                type="button"
                onClick={() => setShowStructureModal(false)}
                className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setConfirmAction("structure");
              }}
              className="p-4 space-y-3 text-xs"
            >
              {structureMode === "class" ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Class
                    </label>
                    <ErpSelect
                      label="Select Class"
                      value={structureGrade}
                      onChange={setStructureGrade}
                      options={CLASS_OPTIONS.filter((c) => c !== "All").map((cls) => ({
                        value: cls,
                        label: cls,
                      }))}
                      className="px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Section
                    </label>
                    <ErpSelect
                      label="Select Section"
                      value={structureSection}
                      onChange={setStructureSection}
                      options={["All", "A", "B", "C", "D"].map((sec) => ({
                        value: sec,
                        label: sec === "All" ? "All Sections" : `Section ${sec}`,
                      }))}
                      className="px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#FDF6EC] border border-amber-200">
                  <p className="font-bold text-slate-900">{structureStudentName}</p>
                  <p className="text-[11px] font-mono text-slate-600">
                    Admission No: {structureAdmNo}
                  </p>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  School Fee (₹) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={structureTotalFee}
                  onChange={(e) => setStructureTotalFee(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full px-3 py-2.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 outline-none focus:border-[#244B3C]"
                />
              </div>

              {showStructureIitField && (
                <div>
                  <label className="font-semibold text-amber-800 block mb-1">
                    IIT Fee (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={structureIitFee}
                    onChange={(e) => setStructureIitFee(e.target.value)}
                    placeholder="e.g. 8000"
                    className="w-full px-3 py-2.5 bg-[#FDF6EC] border border-amber-200 rounded-xl text-sm font-semibold text-slate-900 outline-none focus:border-[#244B3C]"
                  />
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Concession / Scholarship (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={structureConcession}
                  onChange={(e) => setStructureConcession(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 outline-none focus:border-[#244B3C]"
                />
              </div>

              <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600">Net Total</span>
                <span className="font-extrabold text-[#244B3C] text-sm">
                  {formatINR(previewNetTotal)}
                </span>
              </div>

              <button
                type="submit"
                disabled={savingStructure}
                className="w-full py-3 rounded-xl bg-[#244B3C] text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {savingStructure ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <IndianRupee className="w-4 h-4" />
                )}
                <span>{savingStructure ? "Saving..." : "Save Fee Structure"}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Collect Fee Payment */}
      {isPrincipal && collectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto">
            <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between">
              <h3 className="font-serif font-bold text-sm">Collect Fee Payment</h3>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setConfirmAction("collect");
              }}
              className="p-4 space-y-3 text-xs"
            >
              <div className="p-3 rounded-xl bg-[#FDF6EC] border border-amber-200 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-900">
                    {collectTarget.studentName}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {collectTarget.admissionNo} • {collectTarget.grade}-
                    {collectTarget.section}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-500 uppercase">Current Due</p>
                  <p className="font-bold text-rose-600">
                    {formatINR(collectTarget.balanceDue)}
                  </p>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Enter amount collected"
                  className="w-full px-3 py-2.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-[#244B3C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Fee Head
                  </label>
                  <ErpSelect
                    label="Select Fee Head"
                    value={payFeeHead}
                    onChange={setPayFeeHead}
                    options={getFeeHeadOptions(
                      collectTarget.grade,
                      collectTarget.section
                    ).map((head) => ({
                      value: head,
                      label: head,
                    }))}
                    className="px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Payment Mode
                  </label>
                  <ErpSelect
                    label="Select Payment Mode"
                    value={payMode}
                    onChange={setPayMode}
                    options={PAYMENT_MODE_OPTIONS.map((mode) => ({
                      value: mode,
                      label: mode,
                    }))}
                    className="px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {isIitEligible(
                editReceiptTarget.student.grade,
                editReceiptTarget.student.section
              ) &&
                editFeeHead === "IIT Fee" &&
                editReceiptTarget.student.iitFee > 0 && (
                  <div className="px-3 py-2 rounded-xl bg-[#FDF6EC] border border-amber-200 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-amber-900">
                      IIT Fee Balance
                    </span>
                    <span className="font-bold text-rose-600">
                      IIT Due: {formatINR(editReceiptTarget.student.iitBalanceDue)}
                    </span>
                  </div>
                )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={payRemarks}
                  onChange={(e) => setPayRemarks(e.target.value)}
                  placeholder="e.g. Paid via PhonePe / Receipt #..."
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingPayment}
                className="w-full py-3 rounded-xl bg-[#244B3C] text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {savingPayment ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Receipt className="w-4 h-4" />
                )}
                <span>
                  {savingPayment
                    ? "Recording Payment..."
                    : "Save Payment & Generate Receipt"}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Student Payment Receipts List */}
      {receiptsListTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto">
            <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-serif font-bold text-sm truncate">
                  Receipts: {receiptsListTarget.studentName}
                </h3>
                <p className="text-[11px] text-emerald-100">
                  {receiptsListTarget.admissionNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptsListTarget(null)}
                className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {receiptsListTarget.payments.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500">
                  No payments recorded yet for this student.
                </div>
              ) : (
                receiptsListTarget.payments.map((pay) => (
                  <div
                    key={pay.receiptNo}
                    className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#244B3C]">
                          {pay.receiptNo}
                        </p>
                        <p className="text-slate-700 font-semibold mt-0.5">
                          {pay.feeHead} • {pay.paymentMode}
                        </p>
                        <p className="text-[11px] text-slate-500">{pay.date}</p>
                        {pay.remarks && (
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {pay.remarks}
                          </p>
                        )}
                      </div>
                      <p className="font-extrabold text-emerald-700 text-sm shrink-0">
                        {formatINR(pay.amount)}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200/80">
                      <button
                        type="button"
                        onClick={() =>
                          openSingleReceipt(receiptsListTarget, pay)
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#244B3C] text-white text-[11px] font-bold hover:opacity-95"
                      >
                        View Receipt
                      </button>
                      {isPrincipal && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openEditReceiptModal(receiptsListTarget, pay)
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[#FDF6EC] border border-amber-300 text-[#244B3C] text-[11px] font-bold inline-flex items-center gap-1 hover:bg-amber-50"
                            aria-label={`Edit receipt ${pay.receiptNo}`}
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteReceiptTarget({
                                student: receiptsListTarget,
                                payment: pay,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-rose-100"
                            aria-label={`Delete receipt ${pay.receiptNo}`}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Printable Digital Receipt Modal */}
      <FeeReceiptModal
        isOpen={receiptModalState.isOpen}
        onClose={() =>
          setReceiptModalState((prev) => ({ ...prev, isOpen: false }))
        }
        payment={receiptModalState.payment}
        student={receiptModalState.student}
        isIit={receiptModalState.isIit}
        totalFee={receiptModalState.totalFee}
        iitFee={receiptModalState.iitFee}
        concession={receiptModalState.concession}
        netFee={receiptModalState.netFee}
        paidAmount={receiptModalState.paidAmount}
        balanceDue={receiptModalState.balanceDue}
        regularPaid={receiptModalState.regularPaid}
        regularBalanceDue={receiptModalState.regularBalanceDue}
        iitPaid={receiptModalState.iitPaid}
        iitBalanceDue={receiptModalState.iitBalanceDue}
        canEditReceipts={isPrincipal}
        onEditReceipt={(pay) => {
          const ledger = getReceiptModalStudentLedger();
          if (ledger) openEditReceiptModal(ledger, pay);
        }}
        onDeleteReceipt={(pay) => {
          const ledger = getReceiptModalStudentLedger();
          if (ledger) setDeleteReceiptTarget({ student: ledger, payment: pay });
        }}
      />

      {/* Modal 4: Edit Fee Receipt (Principal) */}
      {isPrincipal && editReceiptTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto">
            <div className="bg-[#244B3C] text-white px-4 py-3 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-serif font-bold text-sm">Edit Fee Receipt</h3>
                <p className="text-[11px] text-emerald-100 font-mono truncate">
                  {editReceiptTarget.payment.receiptNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditReceiptTarget(null)}
                className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setConfirmAction("editReceipt");
              }}
              className="p-4 space-y-3 text-xs"
            >
              <div className="p-3 rounded-xl bg-[#FDF6EC] border border-amber-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">
                    {editReceiptTarget.student.studentName}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {editReceiptTarget.student.admissionNo} •{" "}
                    {editReceiptTarget.student.grade}-
                    {editReceiptTarget.student.section}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] text-slate-500 uppercase">Original</p>
                  <p className="font-bold text-emerald-700">
                    {formatINR(editReceiptTarget.payment.amount)}
                  </p>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  placeholder="Enter corrected amount"
                  className="w-full px-3 py-2.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-[#244B3C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Fee Head
                  </label>
                  <ErpSelect
                    label="Select Fee Head"
                    value={editFeeHead}
                    onChange={setEditFeeHead}
                    options={(() => {
                      const base = getFeeHeadOptions(
                        editReceiptTarget.student.grade,
                        editReceiptTarget.student.section
                      );
                      const list = base.includes(editFeeHead)
                        ? base
                        : [editFeeHead, ...base];
                      return list.map((head) => ({ value: head, label: head }));
                    })()}
                    className="px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Payment Mode
                  </label>
                  <ErpSelect
                    label="Select Payment Mode"
                    value={editMode}
                    onChange={setEditMode}
                    options={(PAYMENT_MODE_OPTIONS.includes(editMode)
                      ? PAYMENT_MODE_OPTIONS
                      : [editMode, ...PAYMENT_MODE_OPTIONS]
                    ).map((mode) => ({ value: mode, label: mode }))}
                    className="px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {isIitEligible(
                editReceiptTarget.student.grade,
                editReceiptTarget.student.section
              ) &&
                editFeeHead === "IIT Fee" &&
                editReceiptTarget.student.iitFee > 0 && (
                  <div className="px-3 py-2 rounded-xl bg-[#FDF6EC] border border-amber-200 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-amber-900">
                      IIT Fee Balance
                    </span>
                    <span className="font-bold text-rose-600">
                      IIT Due: {formatINR(editReceiptTarget.student.iitBalanceDue)}
                    </span>
                  </div>
                )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  placeholder="e.g. Corrected fee entry"
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingEditReceipt}
                  onClick={() => setEditReceiptTarget(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditReceipt}
                  className="flex-[2] py-2.5 rounded-xl bg-[#244B3C] text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {savingEditReceipt ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{savingEditReceipt ? "Saving..." : "Save Changes"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 5: Delete Fee Receipt Confirmation (Principal) */}
      <ErpConfirmModal
        isOpen={Boolean(isPrincipal && deleteReceiptTarget)}
        title="Delete Fee Receipt?"
        description="Paid and balance due totals for this student will recalculate automatically."
        summary={
          deleteReceiptTarget
            ? `${deleteReceiptTarget.payment.receiptNo} • ${deleteReceiptTarget.student.studentName} (${deleteReceiptTarget.student.admissionNo}) — ${formatINR(deleteReceiptTarget.payment.amount)}`
            : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="danger"
        isBusy={deletingReceipt}
        onCancel={() => {
          if (!deletingReceipt) setDeleteReceiptTarget(null);
        }}
        onConfirm={handleConfirmDeleteReceipt}
      />

      {/* Action Confirmation Modal for Fee Structure, Payment, and Receipt Edit */}
      <ErpConfirmModal
        isOpen={Boolean(isPrincipal && confirmAction)}
        title={
          confirmAction === "structure"
            ? structureMode === "class"
              ? "Save Class Fee Structure?"
              : "Save Student Fee?"
            : confirmAction === "collect"
              ? "Collect Fee Payment?"
              : "Update Fee Receipt?"
        }
        description={
          confirmAction === "structure"
            ? structureMode === "class"
              ? "This will update the fee structure for active students in the selected class."
              : "This will update the fee structure and concession for this student."
            : confirmAction === "collect"
              ? "This will record a fee payment and generate an official receipt."
              : "This will update the receipt amount/details and recalculate student fee balances."
        }
        summary={
          confirmAction === "structure"
            ? structureMode === "class"
              ? `${structureGrade} • ${structureSection === "All" ? "All Sections" : `Section ${structureSection}`} — Net Fee ${formatINR(previewNetTotal)}`
              : `${structureStudentName} (${structureAdmNo}) — Net Fee ${formatINR(previewNetTotal)}`
            : confirmAction === "collect" && collectTarget
              ? `${collectTarget.studentName} (${collectTarget.admissionNo}) — ${formatINR(Number(payAmount || 0))} • ${payFeeHead} (${payMode})`
              : confirmAction === "editReceipt" && editReceiptTarget
                ? `${editReceiptTarget.payment.receiptNo} • ${editReceiptTarget.student.studentName} — ${formatINR(Number(editAmount || 0))} (${editFeeHead})`
                : undefined
        }
        confirmLabel="Confirm"
        cancelLabel="Recheck"
        tone="save"
        isBusy={
          confirmAction === "structure"
            ? savingStructure
            : confirmAction === "collect"
              ? savingPayment
              : savingEditReceipt
        }
        onCancel={() => {
          if (!savingStructure && !savingPayment && !savingEditReceipt) {
            setConfirmAction(null);
          }
        }}
        onConfirm={async () => {
          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
          if (confirmAction === "structure") {
            await handleSaveStructure(fakeEvent);
          } else if (confirmAction === "collect") {
            await handleRecordPayment(fakeEvent);
          } else if (confirmAction === "editReceipt") {
            await handleSaveEditedReceipt(fakeEvent);
          }
          setConfirmAction(null);
        }}
      />
        </>
      )}
    </ErpLayout>
  );
}
