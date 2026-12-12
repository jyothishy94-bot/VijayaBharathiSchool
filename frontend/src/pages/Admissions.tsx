import React, { useState, useEffect } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { 
  FileText, 
  UserCheck, 
  UploadCloud, 
  CheckCircle2, 
  AlertTriangle, 
  Calendar,
  Loader2,
  ArrowRight,
  ArrowLeft,
  FileCheck
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { 
  submitAdmissionForm, 
  uploadDocumentFile, 
  VALID_CLASSES,
  getBackendUrl,
  fetchPublicSettings,
  DEFAULT_ADMISSIONS_CLOSED_MESSAGE
} from "@/lib/firebase";

export default function Admissions() {
  const [stage, setStage] = useState<1 | 2 | 3 | 4>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [seatsAvailable, setSeatsAvailable] = useState(true);
  const [checkingSeats, setCheckingSeats] = useState(false);
  const [admissionsOpen, setAdmissionsOpen] = useState(true);
  const [admissionsClosedMessage, setAdmissionsClosedMessage] = useState(DEFAULT_ADMISSIONS_CLOSED_MESSAGE);
  const [submittedReferenceCode, setSubmittedReferenceCode] = useState("");

  const [formData, setFormData] = useState({
    studentName: "",
    guardianName: "",
    phone: "",
    grade: "LKG",
    email: "",
    address: "",
    birthDate: "",
    stream: "General",
    previousSchool: ""
  });

  // Fetch global admissions_open status with no-store cache
  useEffect(() => {
    let active = true;
    const loadAdmissionsStatus = async () => {
      try {
        const settings = await fetchPublicSettings();
        if (active) {
          setAdmissionsOpen(settings.admissions_open ?? true);
          setAdmissionsClosedMessage(
            settings.admissions_closed_message || DEFAULT_ADMISSIONS_CLOSED_MESSAGE
          );
        }
      } catch (err) {
        console.warn("Failed to fetch admissions status:", err);
      }
    };

    loadAdmissionsStatus();
    return () => {
      active = false;
    };
  }, []);

  // Event listener hook to check seat availability reactively
  useEffect(() => {
    let active = true;
    const checkSeatAvailability = async () => {
      setCheckingSeats(true);
      try {
        const response = await fetch(
          getBackendUrl(`/api/seats/check?class=${encodeURIComponent(formData.grade)}&track=${encodeURIComponent(formData.stream)}`),
          { cache: "no-store" }
        );
        if (response.ok && active) {
          const res = await response.json();
          setSeatsAvailable(res.available);
          if (res.admissions_open === false) {
            setAdmissionsOpen(false);
            if (res.message) {
              setAdmissionsClosedMessage(res.message);
            }
          }
        }
      } catch (err) {
        console.warn("Failed to check seat availability:", err);
      } finally {
        if (active) {
          setCheckingSeats(false);
        }
      }
    };

    checkSeatAvailability();

    return () => {
      active = false;
    };
  }, [formData.grade, formData.stream]);

  // Step Indicators
  const stepTitles = [
    { num: 1, label: "Inquiry Info" },
    { num: 2, label: "Age & Rules" },
    { num: 3, label: "Doc Vault" },
    { num: 4, label: "Completion" }
  ];

  // Stage 3 File States
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [birthCertFile, setBirthCertFile] = useState<File | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [tcFile, setTcFile] = useState<File | null>(null);

  // Uploaded URLs
  const [photoUrl, setPhotoUrl] = useState("");
  const [birthCertUrl, setBirthCertUrl] = useState("");
  const [aadhaarUrl, setAadhaarUrl] = useState("");
  const [tcUrl, setTcUrl] = useState("");

  const requiresTC = () => {
    const classVal = formData.grade;
    if (classVal === "LKG" || classVal === "UKG" || classVal === "Class 1") {
      return false;
    }
    return true;
  };

  const requiresPreviousSchool = () => {
    const classVal = formData.grade;
    if (classVal === "LKG" || classVal === "UKG" || classVal === "Class 1") {
      return false;
    }
    return true;
  };

  const handleStage1Next = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (
      !formData.studentName || 
      !formData.guardianName || 
      !formData.phone || 
      !formData.birthDate || 
      (requiresPreviousSchool() && !formData.previousSchool)
    ) {
      setErrorMsg("Please complete all required fields.");
      return;
    }
    setStage(2);
  };

  // Eligibility / Age Calculation
  const checkAgeEligibility = () => {
    if (!formData.birthDate) return { age: 0, eligible: false, minRequiredAge: 0, maxRequiredAge: 0 };
    const bDate = new Date(formData.birthDate);
    if (isNaN(bDate.getTime())) return { age: 0, eligible: false, minRequiredAge: 0, maxRequiredAge: 0 };
    const targetDate = new Date("2026-06-01"); // baseline date
    const diffTime = targetDate.getTime() - bDate.getTime();
    const decimalAge = Math.round((diffTime / (1000 * 60 * 60 * 24 * 365.25)) * 100) / 100;

    const getLimits = (grade: string): { min: number; max: number } => {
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
          return { min: 0, max: 99 };
      }
    };

    const limits = getLimits(formData.grade);
    const eligible = decimalAge >= limits.min && decimalAge <= limits.max;
    return {
      age: decimalAge,
      eligible,
      minRequiredAge: limits.min,
      maxRequiredAge: limits.max
    };
  };

  const ageCheck = checkAgeEligibility();

  const handleStage2Next = () => {
    if (!ageCheck.eligible) {
      setErrorMsg(`Note: The applicant's calculated age is ${ageCheck.age} years. The required age range for ${formData.grade} is ${ageCheck.minRequiredAge} to ${ageCheck.maxRequiredAge} years. Please select the correct grade or consult the office.`);
      return;
    }
    setErrorMsg("");
    setStage(3);
  };

  const handleFileUploadsAndSubmit = async () => {
    setErrorMsg("");
    
    // Validations
    if (!photoFile) {
      setErrorMsg("Please select a student passport photograph.");
      return;
    }
    if (!birthCertFile) {
      setErrorMsg("Please select a Birth Certificate copy.");
      return;
    }
    if (!aadhaarFile) {
      setErrorMsg("Please select the Aadhaar Card copy.");
      return;
    }
    if (requiresTC() && !tcFile) {
      setErrorMsg("A Transfer Certificate (TC) is required for Class 2 and above.");
      return;
    }

    setIsSubmitting(true);
    try {
      const timestamp = Date.now();
      const studentSlug = formData.studentName.replace(/\s+/g, "_").toLowerCase();

      // 1. Upload Photo
      const photoPath = `documents/${studentSlug}_${timestamp}/photo.jpg`;
      const uploadedPhoto = await uploadDocumentFile(photoPath, photoFile);
      setPhotoUrl(uploadedPhoto);

      // 2. Upload Birth Cert
      const bcPath = `documents/${studentSlug}_${timestamp}/birth_certificate.pdf`;
      const uploadedBC = await uploadDocumentFile(bcPath, birthCertFile);
      setBirthCertUrl(uploadedBC);

      // 3. Upload Aadhaar
      const aadhaarPath = `documents/${studentSlug}_${timestamp}/aadhaar.pdf`;
      const uploadedAadhaar = await uploadDocumentFile(aadhaarPath, aadhaarFile);
      setAadhaarUrl(uploadedAadhaar);

      // 4. Upload TC (if required)
      let uploadedTC = "";
      if (requiresTC() && tcFile) {
        const tcPath = `documents/${studentSlug}_${timestamp}/transfer_certificate.pdf`;
        uploadedTC = await uploadDocumentFile(tcPath, tcFile);
        setTcUrl(uploadedTC);
      }

      const result = await submitAdmissionForm({
        studentName: formData.studentName,
        guardianName: formData.guardianName,
        phone: formData.phone,
        grade: formData.grade,
        photoUrl: uploadedPhoto,
        birthDate: formData.birthDate,
        email: formData.email,
        address: formData.address,
        birthCertificateUrl: uploadedBC,
        aadhaarUrl: uploadedAadhaar,
        transferCertificateUrl: uploadedTC,
        stream: formData.stream,
        fee: formData.stream === "IIT_FOUNDATION" ? "it costs extra price" : "Standard",
        previousSchool: requiresPreviousSchool() ? formData.previousSchool : ""
      });

      setSubmittedReferenceCode(result.referenceCode);
      setStage(4);
    } catch (err: any) {
      console.error("Submission failed:", err);
      setErrorMsg(`Submission failed: ${err.message || "Unknown file server error"}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 flex flex-col gap-8">
      {/* Visual Header */}
      <div className="text-center">
        <h2 className="text-3xl font-bold font-serif text-[#0d47a1] tracking-tight">
          Student Admissions Desk
        </h2>
        <p className="text-slate-500 text-sm mt-1">
          Apply online and upload records securely to our digital clerk vault.
        </p>
      </div>

      {!admissionsOpen ? (
        <div className="bg-white border border-rose-200 rounded-2xl p-8 shadow-sm text-center flex flex-col items-center gap-4">
          <div className="p-3 bg-rose-50 text-rose-600 rounded-full border border-rose-100">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-xl font-bold text-slate-900 font-serif">
              Admissions Currently Closed
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              {admissionsClosedMessage}
            </p>
          </div>
          <div className="pt-2">
            <Link href="/">
              <Button variant="outline">Back to Home</Button>
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Progress Stepper */}
      <div className="flex justify-between items-center bg-white border border-slate-150 p-4 rounded-2xl shadow-sm">
        {stepTitles.map((step) => (
          <div key={step.num} className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-full font-bold text-xs flex items-center justify-center border transition-all ${
              stage === step.num 
                ? "bg-[#0d47a1] border-[#0d47a1] text-white shadow-md shadow-blue-500/10" 
                : stage > step.num 
                ? "bg-emerald-500 border-emerald-500 text-white" 
                : "bg-slate-50 border-slate-200 text-slate-400"
            }`}>
              {step.num}
            </div>
            <span className={`text-xs font-semibold hidden md:block ${
              stage === step.num ? "text-slate-800" : "text-slate-400"
            }`}>
              {step.label}
            </span>
          </div>
        ))}
      </div>

      {/* Error alert */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-100 p-4 rounded-xl flex items-start gap-2.5 text-rose-700 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STAGE CARDS */}
      <div className="bg-white border border-slate-150 rounded-2xl p-6 md:p-8 shadow-sm min-h-[300px] flex flex-col justify-between gap-8">
        
        {/* STAGE 1: INQUIRY DETAILS */}
        {stage === 1 && (
          <form onSubmit={handleStage1Next} className="flex flex-col gap-4">
            <div className="flex items-center gap-2 text-slate-800 pb-2 border-b border-slate-100">
              <FileText className="w-5 h-5 text-[#0d47a1]" />
              <h3 className="font-bold text-sm uppercase tracking-wider">Demographic Enquiry</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Student Full Name *</label>
                <input
                  type="text"
                  required
                  value={formData.studentName}
                  onChange={(e) => setFormData({ ...formData, studentName: e.target.value })}
                  placeholder="Student name"
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Parent / Guardian Name *</label>
                <input
                  type="text"
                  required
                  value={formData.guardianName}
                  onChange={(e) => setFormData({ ...formData, guardianName: e.target.value })}
                  placeholder="Guardian name"
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Parent Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="Phone number"
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Class Applied For *</label>
                <select
                  value={formData.grade}
                  onChange={(e) => {
                    const selectedGrade = e.target.value;
                    const isIITGrade = ["Class 6", "Class 7", "Class 8", "Class 9"].includes(selectedGrade);
                    const requiresTCAndSchool = !["LKG", "UKG", "Class 1"].includes(selectedGrade);
                    setFormData({ 
                      ...formData, 
                      grade: selectedGrade,
                      stream: isIITGrade ? formData.stream : "General",
                      previousSchool: requiresTCAndSchool ? formData.previousSchool : ""
                    });
                  }}
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                >
                  {VALID_CLASSES.map((cls) => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                </select>
              </div>

              {requiresPreviousSchool() && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-600">Previous School Name *</label>
                  <input
                    type="text"
                    required={requiresPreviousSchool()}
                    value={formData.previousSchool}
                    onChange={(e) => setFormData({ ...formData, previousSchool: e.target.value })}
                    placeholder="Previous school name"
                    className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Birth Date *</label>
                <input
                  type="date"
                  required
                  value={formData.birthDate}
                  onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-slate-600">Email Address (Optional)</label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="Email"
                  className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 mt-2">
              <label className="text-xs font-semibold text-slate-600">Address Details</label>
              <textarea
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                placeholder="Residential Address"
                rows={2}
                className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none"
              />
            </div>

            {/* Conditional IIT Stream selection block */}
            {["Class 6", "Class 7", "Class 8", "Class 9"].includes(formData.grade) && (
              <div className="flex flex-col gap-3 p-4 bg-slate-50 border border-slate-200 rounded-2xl mt-4 text-left">
                <label className="text-xs font-bold text-[#0d47a1] uppercase tracking-wider">Academic Stream *</label>
                <div className="flex flex-col sm:flex-row gap-4">
                  <label className="flex items-center gap-2.5 cursor-pointer bg-white px-4 py-3 rounded-xl border border-slate-200 hover:border-blue-500 transition-colors flex-1 select-none">
                    <input
                      type="radio"
                      name="stream"
                      value="General"
                      checked={formData.stream === "General"}
                      onChange={() => setFormData({ ...formData, stream: "General" })}
                      className="text-[#0d47a1] focus:ring-[#0d47a1] border-slate-300"
                    />
                    <div className="flex flex-col text-left">
                      <span className="text-xs font-bold text-slate-800">General English Medium Wing</span>
                      <span className="text-[10px] text-slate-400 mt-0.5">Standard curriculum for secondary standard.</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer bg-white px-4 py-3 rounded-xl border border-slate-200 hover:border-blue-500 transition-colors flex-1 select-none">
                    <input
                      type="radio"
                      name="stream"
                      value="IIT_FOUNDATION"
                      checked={formData.stream === "IIT_FOUNDATION"}
                      onChange={() => setFormData({ ...formData, stream: "IIT_FOUNDATION" })}
                      className="text-[#0d47a1] focus:ring-[#0d47a1] border-slate-300"
                    />
                    <div className="flex flex-col text-left">
                      <span className="text-xs font-bold text-slate-800">Premium IIT Foundation Wing</span>
                      <span className="text-[10px] text-slate-400 mt-0.5">Advanced math, physics & chemistry tracks.</span>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {/* Conditional pricing breakdown OR warning message */}
            {["Class 6", "Class 7", "Class 8", "Class 9"].includes(formData.grade) && formData.stream === "IIT_FOUNDATION" && (
              seatsAvailable ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-5 mt-4 text-left flex flex-col gap-2 shadow-inner"
                >
                  <div className="flex items-center gap-2 text-amber-700">
                    <span className="text-base">🏆</span>
                    <h4 className="font-bold text-xs uppercase tracking-wider text-amber-800">Academic Wing Details</h4>
                  </div>
                  <div className="text-sm font-semibold text-amber-900 mt-1">
                    it costs extra price
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="bg-red-500/10 border-2 border-red-500 rounded-2xl p-5 mt-4 text-left flex items-start gap-3 shadow-inner"
                >
                  <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-xs uppercase tracking-wider text-red-800">Slots are Full</h4>
                    <p className="text-xs font-semibold text-red-700 mt-0.5">
                      Slots are Full for the Selected Class/Track. We are sorry, the slots are full.
                    </p>
                  </div>
                </motion.div>
              )
            )}

            {/* General warning message for other classes */}
            {!seatsAvailable && (!["Class 6", "Class 7", "Class 8", "Class 9"].includes(formData.grade) || formData.stream !== "IIT_FOUNDATION") && (
              <div className="bg-red-500/10 border-2 border-red-500 rounded-2xl p-5 mt-4 text-left flex items-start gap-3 shadow-inner">
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-xs uppercase tracking-wider text-red-800">Slots are Full</h4>
                  <p className="text-xs font-semibold text-red-700 mt-0.5">
                    Slots are Full for the Selected Class/Track. We are sorry, the slots are full.
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-end mt-4">
              <Button 
                type="submit" 
                disabled={!seatsAvailable || checkingSeats}
                className="bg-[#0d47a1] hover:bg-[#0a3d8c] text-white flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>Continue</span> <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </form>
        )}

        {/* STAGE 2: ELIGIBILITY CHECK */}
        {stage === 2 && (
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2 text-slate-800 pb-2 border-b border-slate-100">
              <UserCheck className="w-5 h-5 text-[#0d47a1]" />
              <h3 className="font-bold text-sm uppercase tracking-wider">Eligibility Verification</h3>
            </div>

            <div className="flex flex-col gap-4 bg-slate-50 p-4 rounded-xl border border-slate-150">
              <div className="flex justify-between items-center border-b border-slate-200 pb-2 text-xs">
                <span className="text-slate-500">Target Grade:</span>
                <span className="font-bold text-[#0d47a1]">{formData.grade}</span>
              </div>
              <div className="flex justify-between items-center border-b border-slate-200 pb-2 text-xs">
                <span className="text-slate-500">Calculated age by school start:</span>
                <span className="font-bold text-slate-800">{ageCheck.age} Years</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Status:</span>
                {ageCheck.eligible ? (
                  <span className="text-emerald-600 font-bold flex items-center gap-1">
                    Eligible for Enrollment
                  </span>
                ) : (
                  <span className="text-amber-600 font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Under-age warning
                  </span>
                )}
              </div>
            </div>

            {/* Document Checklist Dynamic */}
            <div className="flex flex-col gap-2.5">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-widest flex items-center gap-1.5">
                <FileCheck className="w-4 h-4 text-emerald-500" /> Documents Checklist Required
              </h4>
              <ul className="text-xs text-slate-600 space-y-2 pl-2">
                <li className="flex items-center gap-2">&bull; Student passport-size photo</li>
                <li className="flex items-center gap-2">&bull; Government Birth Certificate (Proof of age)</li>
                <li className="flex items-center gap-2">&bull; Aadhaar Card Copy (School Registry sync)</li>
                {requiresTC() && (
                  <li className="flex items-center gap-2 text-amber-600 font-bold">
                    &bull; Previous School Transfer Certificate (TC) & Report Card
                  </li>
                )}
              </ul>
            </div>

            <div className="flex justify-between mt-4">
              <Button onClick={() => setStage(1)} variant="outline" className="flex items-center gap-1">
                <ArrowLeft className="w-4 h-4" /> <span>Back</span>
              </Button>
              <Button onClick={handleStage2Next} className="bg-[#0d47a1] hover:bg-[#0a3d8c] text-white flex items-center gap-1">
                <span>Configure Uploads</span> <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STAGE 3: DIGITAL CERTIFICATE VAULT UPLOAD */}
        {stage === 3 && (
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-2 text-slate-800 pb-2 border-b border-slate-100">
              <UploadCloud className="w-5 h-5 text-[#0d47a1]" />
              <h3 className="font-bold text-sm uppercase tracking-wider">Digital Records Vault</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Photo Upload */}
              <div className="p-4 bg-slate-50 border border-slate-150 rounded-xl flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-700">Passport Size Photograph *</label>
                <input
                  type="file"
                  accept="image/*"
                  required
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#0d47a1] hover:file:bg-blue-100"
                />
                {photoFile && <span className="text-[10px] text-emerald-600 font-medium">Selected: {photoFile.name}</span>}
              </div>

              {/* Birth Certificate Upload */}
              <div className="p-4 bg-slate-50 border border-slate-150 rounded-xl flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-700">Birth Certificate Copy *</label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  required
                  onChange={(e) => setBirthCertFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#0d47a1] hover:file:bg-blue-100"
                />
                {birthCertFile && <span className="text-[10px] text-emerald-600 font-medium">Selected: {birthCertFile.name}</span>}
              </div>

              {/* Aadhaar Copy Upload */}
              <div className="p-4 bg-slate-50 border border-slate-150 rounded-xl flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-700">Aadhaar Card Copy *</label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  required
                  onChange={(e) => setAadhaarFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#0d47a1] hover:file:bg-blue-100"
                />
                {aadhaarFile && <span className="text-[10px] text-emerald-600 font-medium">Selected: {aadhaarFile.name}</span>}
              </div>

              {/* TC Upload (if higher grade) */}
              {requiresTC() && (
                <div className="p-4 bg-slate-50 border border-slate-150 rounded-xl flex flex-col gap-2">
                  <label className="text-xs font-bold text-slate-700">Transfer Certificate (TC) *</label>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    required
                    onChange={(e) => setTcFile(e.target.files?.[0] || null)}
                    className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#0d47a1] hover:file:bg-blue-100"
                  />
                  {tcFile && <span className="text-[10px] text-emerald-600 font-medium">Selected: {tcFile.name}</span>}
                </div>
              )}
            </div>

            <div className="flex justify-between mt-4">
              <Button onClick={() => setStage(2)} variant="outline" disabled={isSubmitting} className="flex items-center gap-1">
                <ArrowLeft className="w-4 h-4" /> <span>Back</span>
              </Button>
              <Button 
                onClick={handleFileUploadsAndSubmit} 
                disabled={isSubmitting || !seatsAvailable}
                className="bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Uploading Vault...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Submit Documents</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* STAGE 4: SUCCESS BANNER */}
        {stage === 4 && (
          <div className="flex flex-col items-center justify-center text-center p-6 gap-6">
            <div className="p-4 bg-emerald-50 text-emerald-500 rounded-full border border-emerald-100 shadow-md">
              <CheckCircle2 className="w-16 h-16" />
            </div>
            
            <div className="flex flex-col gap-2">
              <h3 className="text-2xl font-bold text-[#0d47a1] font-serif">Application Submitted</h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                Thank you for applying to Vijaya Bharathi English Medium School. The uploaded documents have been saved securely inside the clerk review desk.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-150 p-4 rounded-xl text-xs font-mono text-slate-600">
              Reference ID: <span className="font-bold text-slate-800">{submittedReferenceCode}</span>
            </div>

            <div className="border-t border-slate-100 pt-6 w-full flex justify-center gap-4">
              <Link href="/">
                <Button variant="outline">Back to Home</Button>
              </Link>
              <Button 
                onClick={() => {
                  setFormData({
                    studentName: "",
                    guardianName: "",
                    phone: "",
                    grade: "LKG",
                    email: "",
                    address: "",
                    birthDate: "",
                    stream: "General",
                    previousSchool: ""
                  });
                  setSubmittedReferenceCode("");
                  setErrorMsg("");
                  setPhotoFile(null);
                  setBirthCertFile(null);
                  setAadhaarFile(null);
                  setTcFile(null);
                  setStage(1);
                }}
                className="bg-[#0d47a1] hover:bg-[#0a3d8c] text-white"
              >
                Apply for Another Student
              </Button>
            </div>
          </div>
        )}

      </div>
        </>
      )}
    </div>
  );
}