import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Download,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  ErpAiActionPreviewResponse,
  ErpAiAnswerResponse,
  ErpAiClarifyResponse,
  ErpAiHistoryItem,
  ErpAiScanPreviewResponse,
  ErpAiScanRow,
  ErpAiWhatsappAlert,
  ErpApiError,
  ErpUser,
  confirmErpAiAction,
  dispatchErpDataUpdated,
  scanErpAiRegister,
  sendErpAiMessage,
  sendErpAiVoice,
} from "@/lib/erpApi";
import { saveFileToDevice, textToBase64 } from "@/lib/nativeDownload";
import { downloadAiReportPdf } from "@/lib/pdfGenerator";
import { useToast } from "@/hooks/use-toast";

interface ErpAiAssistantProps {
  user: ErpUser;
}

type ActionCardStatus = "pending" | "confirming" | "confirmed" | "cancelled";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  kind?: "answer" | "clarify" | "action_preview" | "scan_preview" | "forbidden" | "error";
  answer?: ErpAiAnswerResponse;
  clarify?: ErpAiClarifyResponse;
  preview?: ErpAiActionPreviewResponse;
  scanPreview?: ErpAiScanPreviewResponse;
  scanRows?: ErpAiScanRow[];
  scanDate?: string;
  actionStatus?: ActionCardStatus;
  confirmedMessage?: string;
  whatsappAlerts?: ErpAiWhatsappAlert[];
  actionError?: string;
}

const MAX_VOICE_SECONDS = 45;

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

async function compressRegisterImage(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load selected image."));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.8)
    );
    return jpegBlob || file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const PRINCIPAL_STARTERS = [
  "Today's attendance",
  "List all notices",
  "Class-wise pending fees",
  "Post a holiday notice",
  "Close admissions",
];

const TEACHER_STARTERS = [
  "Mark my section present today",
  "Students below 75% in my class",
];

function csvEscapeCell(raw: unknown): string {
  const s = String(raw ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildStarterWelcome(user: ErpUser): ChatEntry {
  const isPrincipal = user.role === "principal";
  const scopeText = isPrincipal
    ? "school-wide attendance, marks, fees, students, notices, seats, and admissions"
    : `${user.assignedGrade || "your assigned class"}${
        user.assignedSection ? ` - Section ${user.assignedSection}` : ""
      } attendance, marks, and class roster`;

  return {
    id: "welcome",
    role: "assistant",
    kind: "answer",
    text: `Hello ${user.name || (isPrincipal ? "Principal" : "Teacher")}! Ask questions or give commands in English, Telugu, or Tenglish for ${scopeText}.`,
    answer: {
      type: "answer",
      reply: "",
      highlights: [],
      columns: [],
      rows: [],
      suggested_followups: isPrincipal ? PRINCIPAL_STARTERS : TEACHER_STARTERS,
    },
  };
}

function storageKeyForUser(user: ErpUser): string {
  return `vbhs_erp_ai_chat::${(user.username || "staff").toLowerCase()}::${user.role}`;
}

export function ErpAiAssistant({ user }: ErpAiAssistantProps) {
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>(() => {
    try {
      if (typeof sessionStorage !== "undefined") {
        const saved = sessionStorage.getItem(storageKeyForUser(user));
        if (saved) {
          const parsed = JSON.parse(saved) as ChatEntry[];
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch {
      // Ignore storage parse error
    }
    return [buildStarterWelcome(user)];
  });
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendingMode, setSendingMode] = useState<"text" | "scan" | "voice">("text");
  const [exportingId, setExportingId] = useState<string | null>(null);

  // Camera / Gallery Scan state
  const [showScanMenu, setShowScanMenu] = useState(false);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [pendingScanImage, setPendingScanImage] = useState<{
    blob: Blob;
    previewUrl: string;
    fileName: string;
    sizeKb: number;
  } | null>(null);

  // Voice Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micErrorMsg, setMicErrorMsg] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lockedActionIdsRef = useRef<Set<string>>(new Set());
  const scanMenuRef = useRef<HTMLDivElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingCancelledRef = useRef(false);

  const isAllowed = user.role === "principal" || user.role === "teacher";
  const isPrincipal = user.role === "principal";
  const roleBadgeLabel = isPrincipal ? "Principal Copilot" : "Teacher Assistant";
  const teacherScopeLabel =
    !isPrincipal && user.assignedGrade
      ? `${user.assignedGrade === "ALL" ? "All Classes" : user.assignedGrade} • ${
          user.assignedSection === "ALL"
            ? "All Sections"
            : `Sec ${user.assignedSection || "A"}`
        }`
      : "";

  useEffect(() => {
    if (!isAllowed) return;
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(
          storageKeyForUser(user),
          JSON.stringify(messages.slice(-30))
        );
      }
    } catch {
      // Ignore sessionStorage quota issues
    }
  }, [messages, user, isAllowed]);

  useEffect(() => {
    if (isAllowed && isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen, isSending, isAllowed]);

  useEffect(() => {
    if (!isAllowed || !isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isOpen, isAllowed]);

  useEffect(() => {
    if (!showScanMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (scanMenuRef.current && !scanMenuRef.current.contains(e.target as Node)) {
        setShowScanMenu(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showScanMenu]);

  useEffect(() => {
    return () => {
      if (pendingScanImage?.previewUrl) {
        URL.revokeObjectURL(pendingScanImage.previewUrl);
      }
    };
  }, [pendingScanImage]);

  const stopMicStream = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      recordingCancelledRef.current = true;
      stopMicStream();
    };
  }, []);

  if (!isAllowed) {
    return null;
  }

  const clearPendingScanImage = () => {
    setPendingScanImage((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handleClearChat = () => {
    if (isRecording) {
      cancelVoiceRecording();
    }
    clearPendingScanImage();
    setMicErrorMsg(null);
    setShowScanMenu(false);
    const fresh = [buildStarterWelcome(user)];
    setMessages(fresh);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(storageKeyForUser(user));
      }
    } catch {
      // Ignore storage error
    }
  };

  const buildHistoryPayload = (entries: ChatEntry[]): ErpAiHistoryItem[] => {
    return entries
      .filter((m) => m.id !== "welcome" && m.text.trim().length > 0)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.clarify?.options?.length ? { options: m.clarify.options } : {}),
      }));
  };

  const appendAssistantPayload = (res: Awaited<ReturnType<typeof sendErpAiMessage>>) => {
    if (res.type === "scan_preview") {
      setMessages((prev) => [
        ...prev,
        {
          id: `s_${Date.now()}`,
          role: "assistant",
          kind: "scan_preview",
          text: res.reply,
          scanPreview: res,
          scanRows: res.rows,
          scanDate: res.date,
          actionStatus: "pending",
        },
      ]);
    } else if (res.type === "action_preview") {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          kind: "action_preview",
          text: res.reply,
          preview: res,
          actionStatus: "pending",
          whatsappAlerts: res.whatsapp_alerts,
        },
      ]);
    } else if (res.type === "clarify") {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          kind: "clarify",
          text: res.reply,
          clarify: res,
        },
      ]);
    } else {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          kind: "answer",
          text: res.reply,
          answer: res,
        },
      ]);
    }
  };

  const handleScanFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setShowScanMenu(false);
    if (!file) return;

    setIsCompressingImage(true);
    try {
      const compressedBlob = await compressRegisterImage(file);
      const previewUrl = URL.createObjectURL(compressedBlob);
      const sizeKb = Math.max(1, Math.round(compressedBlob.size / 1024));
      setPendingScanImage((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          blob: compressedBlob,
          previewUrl,
          fileName: file.name || "register.jpg",
          sizeKb,
        };
      });
    } catch (err) {
      toast({
        title: "Image Error",
        description: err instanceof Error ? err.message : "Could not process selected photo.",
        variant: "destructive",
      });
    } finally {
      setIsCompressingImage(false);
    }
  };

  const submitScanImage = async () => {
    if (!pendingScanImage || isSending) return;
    const hint = inputValue.trim();
    const imageToSend = pendingScanImage;

    const userMsg: ChatEntry = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: hint ? `📷 Photo • ${hint}` : "📷 Photo scan",
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    clearPendingScanImage();
    setSendingMode("scan");
    setIsSending(true);

    try {
      const res = await scanErpAiRegister({
        imageBlob: imageToSend.blob,
        fileName: imageToSend.fileName,
        hint,
      });
      appendAssistantPayload(res);
    } catch (err) {
      const isForbidden = err instanceof ErpApiError && err.status === 403;
      const errMsg =
        err instanceof Error ? err.message : "Could not scan the register photo.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          kind: isForbidden ? "forbidden" : "error",
          text: errMsg,
        },
      ]);
    } finally {
      setIsSending(false);
      setSendingMode("text");
    }
  };

  const submitVoiceBlob = async (audioBlob: Blob, mimeType: string) => {
    if (!audioBlob || audioBlob.size === 0) return;
    const historySnapshot = buildHistoryPayload(messages);
    setSendingMode("voice");
    setIsSending(true);

    try {
      const res = await sendErpAiVoice({
        audioBlob,
        mimeType,
        history: historySnapshot,
      });
      const transcriptText = (res.transcript || "").trim();
      if (transcriptText) {
        setMessages((prev) => [
          ...prev,
          {
            id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            role: "user",
            text: `🎤 "${transcriptText}"`,
          },
        ]);
      }
      appendAssistantPayload(res);
    } catch (err) {
      const apiErr = err instanceof ErpApiError ? err : null;
      const isForbidden = apiErr?.status === 403;
      const transcriptText = apiErr?.transcript?.trim();
      const errMsg =
        err instanceof Error ? err.message : "Could not process voice command.";
      setMessages((prev) => [
        ...prev,
        ...(transcriptText
          ? [
              {
                id: `u_${Date.now()}_v`,
                role: "user" as const,
                text: `🎤 "${transcriptText}"`,
              },
            ]
          : []),
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          kind: isForbidden ? "forbidden" : "error",
          text: errMsg,
        },
      ]);
    } finally {
      setIsSending(false);
      setSendingMode("text");
    }
  };

  const startVoiceRecording = async () => {
    if (isSending || isRecording) return;
    setMicErrorMsg(null);
    setShowScanMenu(false);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicErrorMsg(
        "Voice recording is not supported in this browser or WebView. Please type your command instead."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordingCancelledRef.current = false;
      audioChunksRef.current = [];

      const candidateTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ];
      const chosenMime = candidateTypes.find(
        (t) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(t)
      );
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = recordingCancelledRef.current;
        const mime = recorder.mimeType || chosenMime || "audio/webm";
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        stopMicStream();
        setIsRecording(false);
        setRecordingSeconds(0);

        if (!wasCancelled && chunks.length > 0) {
          const blob = new Blob(chunks, { type: mime });
          void submitVoiceBlob(blob, mime);
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_VOICE_SECONDS) {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
              mediaRecorderRef.current.stop();
            }
            return MAX_VOICE_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      stopMicStream();
      setIsRecording(false);
      setRecordingSeconds(0);
      const errName = err instanceof Error ? err.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setMicErrorMsg(
          "Microphone access was denied. Please allow Microphone permission in your browser site settings or Android App Settings → Permissions → Microphone."
        );
      } else {
        setMicErrorMsg(
          err instanceof Error
            ? `Could not access microphone: ${err.message}`
            : "Could not start microphone recording."
        );
      }
    }
  };

  const stopAndSendVoiceRecording = () => {
    recordingCancelledRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      stopMicStream();
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  };

  const cancelVoiceRecording = () => {
    recordingCancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      stopMicStream();
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  };

  const submitPrompt = async (promptText: string) => {
    if (pendingScanImage) {
      await submitScanImage();
      return;
    }

    const clean = promptText.trim();
    if (!clean || isSending) return;

    const userMsg: ChatEntry = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: clean,
    };

    const historySnapshot = buildHistoryPayload(messages);
    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setSendingMode("text");
    setIsSending(true);

    try {
      const res = await sendErpAiMessage(clean, historySnapshot);
      appendAssistantPayload(res);
    } catch (err) {
      const isForbidden = err instanceof ErpApiError && err.status === 403;
      const errMsg =
        err instanceof Error ? err.message : "Could not process your request.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          kind: isForbidden ? "forbidden" : "error",
          text: errMsg,
        },
      ]);
    } finally {
      setIsSending(false);
      setSendingMode("text");
    }
  };

  const updateScanRow = (
    entryId: string,
    rowId: string,
    patch: Partial<ErpAiScanRow>
  ) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== entryId || !m.scanRows) return m;
        return {
          ...m,
          actionError: undefined,
          scanRows: m.scanRows.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)),
        };
      })
    );
  };

  const updateScanDate = (entryId: string, nextDate: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId ? { ...m, scanDate: nextDate, actionError: undefined } : m
      )
    );
  };

  const handleConfirmScan = async (entryId: string) => {
    const target = messages.find((m) => m.id === entryId);
    if (
      !target?.scanPreview ||
      !target.scanRows ||
      target.actionStatus !== "pending" ||
      lockedActionIdsRef.current.has(entryId)
    ) {
      return;
    }

    const scan = target.scanPreview;
    const activeRows = target.scanRows.filter((r) => r.included && r.matched && r.admissionNo);
    if (activeRows.length === 0) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? {
                ...m,
                actionError: "Please match at least one student row before confirming.",
              }
            : m
        )
      );
      return;
    }

    let payloadToConfirm: Record<string, unknown>;
    if (scan.mode === "update_students_scan") {
      const updatesList: Array<{ admissionNo: string; updates: Record<string, string> }> = [];
      for (const r of activeRows) {
        const cleanVal = r.value.trim();
        if (!cleanVal) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === entryId
                ? {
                    ...m,
                    actionError: `Please enter a valid ${r.field || "phone"} value for ${r.studentName || r.rawName} (or uncheck Use).`,
                  }
                : m
            )
          );
          return;
        }
        updatesList.push({
          admissionNo: r.admissionNo,
          updates: { [r.field || "phone"]: cleanVal },
        });
      }
      payloadToConfirm = { updatesList };
    } else if (scan.mode === "attendance") {
      const records: Record<string, "Present" | "Absent"> = {};
      for (const r of activeRows) {
        records[r.admissionNo] = r.value === "Absent" ? "Absent" : "Present";
      }
      const effDate = target.scanDate || scan.date;
      if (!effDate) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === entryId ? { ...m, actionError: "Please select a valid attendance date." } : m
          )
        );
        return;
      }
      payloadToConfirm = {
        dayType: "working",
        grade: scan.grade,
        section: scan.section,
        date: effDate,
        records,
      };
    } else {
      const entries: Array<Record<string, unknown>> = [];
      for (const r of activeRows) {
        if (r.absent) {
          entries.push({
            examName: scan.examName,
            admissionNo: r.admissionNo,
            subject: scan.subject,
            absent: true,
          });
        } else {
          const parsed = Number(r.value);
          if (r.value.trim() === "" || Number.isNaN(parsed) || parsed < 0 || parsed > scan.maxMarks) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === entryId
                  ? {
                      ...m,
                      actionError: `Invalid score '${r.value}' for ${r.studentName || r.rawName}. Allowed range: 0 to ${scan.maxMarks} (or mark AB).`,
                    }
                  : m
              )
            );
            return;
          }
          entries.push({
            examName: scan.examName,
            admissionNo: r.admissionNo,
            subject: scan.subject,
            score: parsed,
            absent: false,
          });
        }
      }
      payloadToConfirm = {
        examName: scan.examName,
        entries,
      };
    }

    lockedActionIdsRef.current.add(entryId);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId
          ? { ...m, actionStatus: "confirming", actionError: undefined }
          : m
      )
    );

    try {
      const res = await confirmErpAiAction({
        action_id: scan.action_id,
        action_type: scan.action_type,
        payload: payloadToConfirm,
        source: "ai_scan",
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? {
                ...m,
                actionStatus: "confirmed",
                confirmedMessage: res.message,
                whatsappAlerts: res.whatsapp_alerts || m.whatsappAlerts,
              }
            : m
        )
      );

      if (Array.isArray(res.refresh_targets) && res.refresh_targets.length > 0) {
        dispatchErpDataUpdated(res.refresh_targets);
      }

      toast({
        title: "Scan Applied Successfully",
        description: res.message,
      });
    } catch (err) {
      lockedActionIdsRef.current.delete(entryId);
      const errMsg =
        err instanceof Error ? err.message : "Failed to apply scanned records.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? { ...m, actionStatus: "pending", actionError: errMsg }
            : m
        )
      );
      toast({
        title: "Update Failed",
        description: errMsg,
        variant: "destructive",
      });
    }
  };

  const handleConfirmAction = async (entryId: string) => {
    const target = messages.find((m) => m.id === entryId);
    if (
      !target?.preview ||
      target.actionStatus !== "pending" ||
      lockedActionIdsRef.current.has(entryId)
    ) {
      return;
    }
    lockedActionIdsRef.current.add(entryId);

    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId
          ? { ...m, actionStatus: "confirming", actionError: undefined }
          : m
      )
    );

    try {
      const res = await confirmErpAiAction({
        action_id: target.preview.action_id,
        action_type: target.preview.action_type,
        payload: target.preview.payload,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? {
                ...m,
                actionStatus: "confirmed",
                confirmedMessage: res.message,
                whatsappAlerts: res.whatsapp_alerts || m.whatsappAlerts,
              }
            : m
        )
      );

      if (Array.isArray(res.refresh_targets) && res.refresh_targets.length > 0) {
        dispatchErpDataUpdated(res.refresh_targets);
      }

      toast({
        title: "Applied Successfully",
        description: res.message,
      });
    } catch (err) {
      lockedActionIdsRef.current.delete(entryId);
      const errMsg =
        err instanceof Error ? err.message : "Failed to apply update.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === entryId
            ? { ...m, actionStatus: "pending", actionError: errMsg }
            : m
        )
      );
      toast({
        title: "Update Failed",
        description: errMsg,
        variant: "destructive",
      });
    }
  };

  const handleCancelAction = (entryId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === entryId ? { ...m, actionStatus: "cancelled" } : m
      )
    );
  };

  const handleExportCsv = async (entry: ChatEntry) => {
    const ans = entry.answer;
    if (!ans) return;
    setExportingId(`${entry.id}_csv`);
    try {
      const lines: string[] = [];
      if (ans.columns.length > 0 && ans.rows.length > 0) {
        lines.push(ans.columns.map(csvEscapeCell).join(","));
        ans.rows.forEach((row) => {
          lines.push(row.map(csvEscapeCell).join(","));
        });
      } else if (ans.highlights.length > 0) {
        lines.push("Metric,Value");
        ans.highlights.forEach((h) => {
          lines.push(`${csvEscapeCell(h.label)},${csvEscapeCell(h.value)}`);
        });
      }
      const csvText = "\uFEFF" + lines.join("\r\n") + "\r\n";
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await saveFileToDevice({
        base64Data: textToBase64(csvText),
        fileName: `VBHS_AI_Export_${stamp}.csv`,
        mimeType: "text/csv",
      });
      toast({
        title: "CSV Exported",
        description:
          res.method === "android"
            ? `Saved ${res.fileName} to Downloads.`
            : `Downloaded ${res.fileName}.`,
      });
    } catch (err) {
      toast({
        title: "CSV Export Failed",
        description: err instanceof Error ? err.message : "Could not export CSV.",
        variant: "destructive",
      });
    } finally {
      setExportingId(null);
    }
  };

  const handleExportPdf = async (entry: ChatEntry) => {
    const ans = entry.answer;
    if (!ans) return;
    setExportingId(`${entry.id}_pdf`);
    try {
      const res = await downloadAiReportPdf({
        title: isPrincipal ? "Principal Copilot Report" : "Class Teacher Report",
        subtitle: roleBadgeLabel.toUpperCase(),
        summaryText: entry.text,
        highlights: ans.highlights,
        columns: ans.columns,
        rows: ans.rows,
        generatedBy: user.name || roleBadgeLabel,
      });
      toast({
        title: "PDF Ready",
        description: `Downloaded ${res.filename}.`,
      });
    } catch (err) {
      toast({
        title: "PDF Export Failed",
        description: err instanceof Error ? err.message : "Could not generate PDF.",
        variant: "destructive",
      });
    } finally {
      setExportingId(null);
    }
  };

  const openWhatsAppAlert = (alert: ErpAiWhatsappAlert) => {
    if (!alert.waUrl) return;
    const opened = window.open(alert.waUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = alert.waUrl;
    }
  };

  return (
    <>
      {/* Floating Corner AI Button inside logged-in ERP shell */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open ERP AI Assistant"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
          className="fixed bottom-5 right-5 z-50 h-12 px-4 rounded-full bg-[#244B3C] hover:bg-[#1b3a2e] text-white border-2 border-[#FDF6EC] shadow-xl flex items-center gap-2 hover:scale-105 active:scale-95 transition-all duration-200"
        >
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-xs font-bold tracking-wide">AI Copilot</span>
        </button>
      )}

      {/* Full-Screen (Mobile) / Sleek Side-Drawer (Desktop) Light-Themed AI Chatbot */}
      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="ERP AI Assistant"
            className="fixed inset-0 z-[95] flex justify-end bg-slate-900/25 backdrop-blur-[1px] animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-full md:w-[440px] lg:w-[480px] bg-[#F7F8FA] text-slate-900 md:border-l md:border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200"
            >
              {/* Clean Light Header */}
              <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#FDF6EC] border border-amber-200 text-[#244B3C] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h2 className="font-serif font-bold text-sm text-slate-900 truncate">
                        VBHS AI Assistant
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isPrincipal
                            ? "bg-[#FDF6EC] border-amber-300 text-[#244B3C]"
                            : "bg-[#E3F2FD] border-sky-200 text-[#0284C7]"
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {roleBadgeLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {isPrincipal
                        ? "English, Telugu & Tenglish • Full ERP Access"
                        : `Scoped: ${teacherScopeLabel || "Assigned Class"}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearChat}
                    title="Clear Chat"
                    aria-label="Clear Chat"
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Close AI Assistant"
                    className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Quick Starter Chips Strip */}
              <div className="bg-[#FDF6EC]/80 border-b border-amber-200/70 px-3.5 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {(isPrincipal ? PRINCIPAL_STARTERS : TEACHER_STARTERS).map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isSending}
                    onClick={() => submitPrompt(chip)}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-semibold whitespace-nowrap shrink-0 shadow-2xs disabled:opacity-50 transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Chat Messages Area */}
              <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3.5">
                {messages.map((entry) => {
                  if (entry.role === "user") {
                    return (
                      <div key={entry.id} className="flex justify-end">
                        <div className="max-w-[85%] bg-[#244B3C] text-white rounded-2xl rounded-br-sm px-3.5 py-2.5 text-xs leading-relaxed shadow-sm whitespace-pre-wrap">
                          {entry.text}
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "forbidden" || entry.kind === "error") {
                    const isForbidden = entry.kind === "forbidden";
                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div
                          className={`max-w-[92%] rounded-2xl rounded-bl-sm p-3.5 text-xs leading-relaxed border shadow-sm flex items-start gap-2.5 ${
                            isForbidden
                              ? "bg-amber-50 border-amber-300 text-amber-950"
                              : "bg-rose-50 border-rose-200 text-rose-800"
                          }`}
                        >
                          {isForbidden ? (
                            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className="font-bold mb-0.5">
                              {isForbidden ? "Permission Restricted" : "Assistant Notice"}
                            </p>
                            <p className="whitespace-pre-wrap">{entry.text}</p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "clarify") {
                    const clar = entry.clarify;
                    const clarColumns = clar?.columns || [];
                    const clarRows = clar?.rows || [];
                    const clarChips =
                      (clar?.options && clar.options.length > 0
                        ? clar.options
                        : clar?.suggested_followups) || [];

                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div className="w-full max-w-[95%] bg-white border border-sky-200 rounded-2xl rounded-bl-sm p-3.5 shadow-sm space-y-2.5 text-xs">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-extrabold uppercase tracking-wider">
                            <HelpCircle className="w-3 h-3" />
                            <span>Clarification Needed</span>
                          </div>
                          <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                            {entry.text}
                          </p>

                          {clarColumns.length > 0 && clarRows.length > 0 && (
                            <div className="border border-slate-200 rounded-xl overflow-x-auto">
                              <table className="w-full text-[11px] text-left">
                                <thead className="bg-[#244B3C] text-white text-[10px] uppercase">
                                  <tr>
                                    {clarColumns.map((col, idx) => (
                                      <th key={idx} className="py-1.5 px-2.5 whitespace-nowrap font-bold">
                                        {col}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {clarRows.map((row, rIdx) => (
                                    <tr key={rIdx} className={rIdx % 2 === 0 ? "bg-white" : "bg-slate-50/70"}>
                                      {row.map((cell, cIdx) => (
                                        <td key={cIdx} className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {clarChips.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                              {clarChips.map((chip, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => submitPrompt(chip)}
                                  className="px-2.5 py-1 rounded-full bg-[#FDF6EC] hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  {chip}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "scan_preview" && entry.scanPreview) {
                    const scan = entry.scanPreview;
                    const rows = entry.scanRows || scan.rows;
                    const status = entry.actionStatus || "pending";
                    const isConfirmed = status === "confirmed";
                    const isCancelled = status === "cancelled";
                    const isConfirming = status === "confirming";
                    const matchedNow = rows.filter((r) => r.included && r.matched).length;
                    const reviewNow = rows.filter(
                      (r) =>
                        r.included &&
                        (!r.matched ||
                          r.needsReview ||
                          r.confidence === "low" ||
                          r.confidence === "medium")
                    ).length;
                    const alertsWithPhone = (entry.whatsappAlerts || []).filter(
                      (a) => a.hasPhone
                    );

                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div
                          className={`w-full max-w-[97%] rounded-2xl rounded-bl-sm border shadow-sm overflow-hidden ${
                            isConfirmed
                              ? "bg-emerald-50 border-emerald-300"
                              : isCancelled
                                ? "bg-slate-50 border-slate-200 opacity-80"
                                : "bg-white border-amber-300"
                          }`}
                        >
                          {/* Scan Preview Card Header */}
                          <div
                            className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 flex-wrap ${
                              isConfirmed
                                ? "bg-emerald-100/70 border-emerald-200 text-emerald-900"
                                : isCancelled
                                  ? "bg-slate-100 border-slate-200 text-slate-600"
                                  : "bg-[#FDF6EC] border-amber-200 text-[#244B3C]"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isConfirmed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              ) : (
                                <Camera className="w-4 h-4 text-amber-600 shrink-0" />
                              )}
                              <span className="text-[11px] font-extrabold uppercase tracking-wider truncate">
                                {isConfirmed
                                  ? "Scan Confirmed & Applied"
                                  : isCancelled
                                    ? "Scan Cancelled"
                                    : "Editable Scan Preview"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-[10px] font-extrabold text-[#244B3C]">
                                {scan.mode === "attendance"
                                  ? "Attendance"
                                  : scan.mode === "update_students_scan"
                                    ? "Update Student Phones"
                                    : "Marks"}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700">
                                {scan.grade || "Class"}
                                {scan.section ? ` • Sec ${scan.section}` : ""}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                                Matched {matchedNow}/{rows.length}
                              </span>
                              {reviewNow > 0 && !isConfirmed && !isCancelled && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-900">
                                  {reviewNow} Review
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="p-3 space-y-2.5 text-xs">
                            {scan.holidayWarning && !isConfirmed && !isCancelled && (
                              <div className="px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-semibold flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                                <span>{scan.holidayWarning}</span>
                              </div>
                            )}

                            <p className="font-semibold text-slate-900 leading-relaxed">
                              {isConfirmed && entry.confirmedMessage
                                ? entry.confirmedMessage
                                : scan.reply}
                            </p>

                            {/* Context Strip: Date or Exam / Subject / Max */}
                            {!isConfirmed && !isCancelled && scan.mode !== "update_students_scan" && (
                              <div className="flex flex-wrap items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                                {scan.mode === "attendance" ? (
                                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                                    <span>Date:</span>
                                    <input
                                      type="date"
                                      value={entry.scanDate || scan.date}
                                      disabled={isConfirming}
                                      onChange={(e) => updateScanDate(entry.id, e.target.value)}
                                      className="px-2 py-0.5 rounded-lg bg-white border border-slate-300 text-slate-900 text-[11px] font-bold"
                                    />
                                  </label>
                                ) : (
                                  <>
                                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-bold text-[#244B3C]">
                                      {scan.examName}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-800">
                                      {scan.subject}
                                    </span>
                                    <span className="text-slate-600 font-semibold">
                                      Max: {scan.maxMarks}
                                    </span>
                                  </>
                                )}
                              </div>
                            )}

                            {/* Editable Scan Rows Table */}
                            {!isConfirmed && (
                              <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
                                <table className="w-full text-[11px] text-left">
                                  <thead className="bg-[#244B3C] text-white text-[10px] uppercase">
                                    <tr>
                                      <th className="py-1.5 px-2 whitespace-nowrap">Roll</th>
                                      <th className="py-1.5 px-2 whitespace-nowrap">Student</th>
                                      {scan.mode === "update_students_scan" && (
                                        <>
                                          <th className="py-1.5 px-2 whitespace-nowrap">Field</th>
                                          <th className="py-1.5 px-2 whitespace-nowrap">Before (DB)</th>
                                        </>
                                      )}
                                      <th className="py-1.5 px-2 whitespace-nowrap">
                                        {scan.mode === "attendance"
                                          ? "Status"
                                          : scan.mode === "update_students_scan"
                                            ? "After (Sheet)"
                                            : `Score / ${scan.maxMarks}`}
                                      </th>
                                      <th className="py-1.5 px-1.5 text-center whitespace-nowrap">Use</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {rows.map((row) => {
                                      const isHighlighted =
                                        row.included &&
                                        (!row.matched ||
                                          row.needsReview ||
                                          row.confidence === "low" ||
                                          row.confidence === "medium");
                                      const numVal = Number(row.value);
                                      const invalidMark =
                                        scan.mode === "marks" &&
                                        row.included &&
                                        !row.absent &&
                                        (row.value.trim() === "" ||
                                          Number.isNaN(numVal) ||
                                          numVal < 0 ||
                                          numVal > scan.maxMarks);

                                      return (
                                        <tr
                                          key={row.rowId}
                                          className={
                                            !row.included
                                              ? "bg-slate-50 opacity-50"
                                              : isHighlighted || invalidMark
                                                ? "bg-amber-50/95"
                                                : "bg-white"
                                          }
                                        >
                                          <td className="py-1.5 px-2 font-mono text-[10px] text-slate-600 whitespace-nowrap align-top">
                                            {row.rollNo || "—"}
                                          </td>
                                          <td className="py-1.5 px-2 min-w-[145px] align-top space-y-1">
                                            <select
                                              disabled={isConfirming || isCancelled || !row.included}
                                              value={row.admissionNo}
                                              onChange={(e) => {
                                                const selAdm = e.target.value;
                                                const opt = scan.rosterOptions.find(
                                                  (o) => o.admissionNo === selAdm
                                                );
                                                updateScanRow(entry.id, row.rowId, {
                                                  admissionNo: selAdm,
                                                  studentName: opt?.studentName || "",
                                                  rollNo: opt?.rollNo || row.rollNo,
                                                  matched: Boolean(opt),
                                                  needsReview: !opt,
                                                  confidence: opt ? "high" : "low",
                                                  note: opt ? "" : "Unmatched",
                                                });
                                              }}
                                              className={`w-full rounded-lg border px-1.5 py-1 text-[11px] font-semibold bg-white outline-none ${
                                                !row.matched
                                                  ? "border-amber-400 text-amber-900"
                                                  : "border-slate-200 text-slate-900"
                                              }`}
                                            >
                                              <option value="">— Select Student —</option>
                                              {scan.rosterOptions.map((opt) => (
                                                <option key={opt.admissionNo} value={opt.admissionNo}>
                                                  {opt.rollNo !== "—" ? `#${opt.rollNo} ` : ""}
                                                  {opt.studentName}
                                                </option>
                                              ))}
                                            </select>
                                            {(row.rawName &&
                                              row.rawName.toLowerCase() !==
                                                (row.studentName || "").toLowerCase()) ||
                                            row.note ? (
                                              <p className="text-[10px] leading-tight text-amber-800">
                                                OCR: &ldquo;{row.rawName}&rdquo;
                                                {row.note ? ` • ${row.note}` : ""}
                                              </p>
                                            ) : null}
                                          </td>
                                          {scan.mode === "update_students_scan" && (
                                            <>
                                              <td className="py-1.5 px-2 whitespace-nowrap align-top text-slate-600 font-semibold">
                                                {row.field || "phone"}
                                              </td>
                                              <td className="py-1.5 px-2 whitespace-nowrap align-top text-slate-500">
                                                {row.beforeValue || "—"}
                                              </td>
                                            </>
                                          )}
                                          <td className="py-1.5 px-2 whitespace-nowrap align-top">
                                            {scan.mode === "attendance" ? (
                                              <button
                                                type="button"
                                                disabled={isConfirming || isCancelled || !row.included}
                                                onClick={() =>
                                                  updateScanRow(entry.id, row.rowId, {
                                                    value:
                                                      row.value === "Absent" ? "Present" : "Absent",
                                                    needsReview: false,
                                                    confidence: "high",
                                                  })
                                                }
                                                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border transition-colors ${
                                                  row.value === "Absent"
                                                    ? "bg-rose-50 border-rose-300 text-rose-700"
                                                    : "bg-emerald-50 border-emerald-300 text-emerald-700"
                                                }`}
                                              >
                                                {row.value === "Absent" ? "Absent" : "Present"}
                                              </button>
                                            ) : scan.mode === "update_students_scan" ? (
                                              <input
                                                type="tel"
                                                disabled={isConfirming || isCancelled || !row.included}
                                                value={row.value}
                                                onChange={(e) =>
                                                  updateScanRow(entry.id, row.rowId, {
                                                    value: e.target.value,
                                                    needsReview: false,
                                                    confidence: "high",
                                                  })
                                                }
                                                className="w-28 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-[#244B3C] outline-none"
                                              />
                                            ) : (
                                              <div className="flex items-center gap-1">
                                                <input
                                                  type="number"
                                                  step="0.5"
                                                  min={0}
                                                  max={scan.maxMarks}
                                                  disabled={
                                                    isConfirming ||
                                                    isCancelled ||
                                                    !row.included ||
                                                    row.absent
                                                  }
                                                  value={row.absent ? "" : row.value}
                                                  placeholder={row.absent ? "AB" : "0"}
                                                  onChange={(e) =>
                                                    updateScanRow(entry.id, row.rowId, {
                                                      value: e.target.value,
                                                      absent: false,
                                                      needsReview: false,
                                                      confidence: "high",
                                                    })
                                                  }
                                                  className={`w-14 px-1.5 py-1 rounded-lg border text-[11px] font-bold bg-white outline-none ${
                                                    invalidMark
                                                      ? "border-rose-400 text-rose-700"
                                                      : "border-slate-300 text-slate-900"
                                                  }`}
                                                />
                                                <button
                                                  type="button"
                                                  disabled={isConfirming || isCancelled || !row.included}
                                                  onClick={() =>
                                                    updateScanRow(entry.id, row.rowId, {
                                                      absent: !row.absent,
                                                      value: !row.absent ? "AB" : "",
                                                      needsReview: false,
                                                      confidence: "high",
                                                    })
                                                  }
                                                  className={`px-1.5 py-1 rounded-lg border text-[10px] font-extrabold ${
                                                    row.absent
                                                      ? "bg-rose-100 border-rose-300 text-rose-800"
                                                      : "bg-slate-100 border-slate-200 text-slate-600"
                                                  }`}
                                                >
                                                  AB
                                                </button>
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-1.5 px-1.5 text-center align-top">
                                            <input
                                              type="checkbox"
                                              checked={row.included}
                                              disabled={isConfirming || isCancelled}
                                              onChange={(e) =>
                                                updateScanRow(entry.id, row.rowId, {
                                                  included: e.target.checked,
                                                })
                                              }
                                              aria-label={`Include ${row.studentName || row.rawName}`}
                                              className="w-3.5 h-3.5 accent-[#244B3C] mt-1"
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {entry.actionError && (
                              <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-start gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{entry.actionError}</span>
                              </div>
                            )}

                            {isConfirmed && (
                              <div className="space-y-2">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Live ERP &amp; Database Synced</span>
                                </div>
                                {alertsWithPhone.length > 0 && (
                                  <div className="pt-1 space-y-1.5">
                                    <p className="text-[11px] font-bold text-slate-700">
                                      Send Absent Alert on WhatsApp:
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      {alertsWithPhone.map((al) => (
                                        <button
                                          key={al.admissionNo}
                                          type="button"
                                          onClick={() => openWhatsAppAlert(al)}
                                          className="px-2.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-xs"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" />
                                          <span>{al.studentName}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {(status === "pending" || isConfirming) && (
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleCancelAction(entry.id)}
                                  className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleConfirmScan(entry.id)}
                                  className="flex-1 py-2 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60"
                                >
                                  {isConfirming ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Applying...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Confirm &amp; Apply</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (entry.kind === "action_preview" && entry.preview) {
                    const prev = entry.preview;
                    const status = entry.actionStatus || "pending";
                    const isConfirmed = status === "confirmed";
                    const isCancelled = status === "cancelled";
                    const isConfirming = status === "confirming";
                    const affectedCount = prev.affectedItems?.length || 0;
                    const isLargeBulk = affectedCount > 10;
                    const isClearOrReset =
                      prev.action_type.includes("delete") ||
                      prev.action_type.includes("clear") ||
                      prev.payload?.feeMode === "clear" ||
                      prev.payload?.deleteReceipt === true;
                    const isDestructive = Boolean(
                      prev.isDestructive ||
                        isClearOrReset ||
                        isLargeBulk
                    );
                    const scopeBadgeText =
                      prev.scopeBadge ||
                      (affectedCount > 1
                        ? `BULK • ${affectedCount} records`
                        : "SINGLE • 1 record");
                    const alertsWithPhone = (entry.whatsappAlerts || []).filter(
                      (a) => a.hasPhone
                    );

                    return (
                      <div key={entry.id} className="flex justify-start">
                        <div
                          className={`w-full max-w-[95%] rounded-2xl rounded-bl-sm border shadow-sm overflow-hidden ${
                            isConfirmed
                              ? "bg-emerald-50 border-emerald-300"
                              : isCancelled
                                ? "bg-slate-50 border-slate-200 opacity-80"
                                : isDestructive
                                  ? "bg-white border-rose-300"
                                  : "bg-white border-amber-300"
                          }`}
                        >
                          {/* Preview Card Header */}
                          <div
                            className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 flex-wrap ${
                              isConfirmed
                                ? "bg-emerald-100/70 border-emerald-200 text-emerald-900"
                                : isCancelled
                                  ? "bg-slate-100 border-slate-200 text-slate-600"
                                  : isDestructive
                                    ? "bg-rose-50 border-rose-200 text-rose-900"
                                    : "bg-[#FDF6EC] border-amber-200 text-[#244B3C]"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isConfirmed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              ) : isDestructive ? (
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                              ) : (
                                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                              )}
                              <span className="text-[11px] font-extrabold uppercase tracking-wider truncate">
                                {isConfirmed
                                  ? "Confirmed & Applied"
                                  : isCancelled
                                    ? "Action Cancelled"
                                    : isClearOrReset
                                      ? "Destructive Action • Confirm"
                                      : isLargeBulk
                                        ? "Large Bulk Update • Confirm"
                                        : "Confirmation Required"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold tracking-wide ${
                                  affectedCount > 1
                                    ? "bg-amber-100/90 border-amber-300 text-amber-950"
                                    : "bg-white/90 border-slate-200 text-slate-700"
                                }`}
                              >
                                {scopeBadgeText}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-white/90 border border-slate-200 text-[10px] font-mono font-bold text-slate-700">
                                {prev.action_type}
                              </span>
                            </div>
                          </div>

                          <div className="p-3.5 space-y-2.5 text-xs">
                            {isDestructive && !isConfirmed && !isCancelled && (
                              <div className="px-2.5 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-[11px] font-semibold flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>
                                  {isClearOrReset
                                    ? "Destructive delete / reset warning — please review the affected records before applying."
                                    : `Large bulk update warning — ${affectedCount} records will be modified at once.`}
                                </span>
                              </div>
                            )}

                            <p className="font-semibold text-slate-900 leading-relaxed">
                              {isConfirmed && entry.confirmedMessage
                                ? entry.confirmedMessage
                                : prev.summary || entry.text}
                            </p>

                            {prev.affectedItems && prev.affectedItems.length > 0 && !isConfirmed && (
                              <div
                                className={`px-2.5 py-2 rounded-xl border text-[11px] space-y-0.5 ${
                                  isClearOrReset
                                    ? "bg-rose-50/70 border-rose-200 text-rose-950"
                                    : "bg-[#FDF6EC]/80 border-amber-200 text-slate-800"
                                }`}
                              >
                                <p
                                  className={`font-bold text-[10px] uppercase tracking-wider ${
                                    isClearOrReset ? "text-rose-700" : "text-amber-800"
                                  }`}
                                >
                                  Sample Affected Items ({prev.affectedItems.length})
                                </p>
                                <ul className="list-disc pl-4 space-y-0.5">
                                  {prev.affectedItems.slice(0, 8).map((item, idx) => (
                                    <li key={idx} className="break-words">{item}</li>
                                  ))}
                                  {prev.affectedItems.length > 8 && (
                                    <li
                                      className={`italic font-semibold ${
                                        isClearOrReset ? "text-rose-700" : "text-[#244B3C]"
                                      }`}
                                    >
                                      + {prev.affectedItems.length - 8} more...
                                    </li>
                                  )}
                                </ul>
                              </div>
                            )}

                            {/* Changes Table */}
                            {prev.changes && prev.changes.length > 0 && (
                              <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
                                <table className="w-full text-[11px] text-left">
                                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                                    <tr>
                                      <th className="py-1.5 px-2.5">Field</th>
                                      <th className="py-1.5 px-2.5">Before</th>
                                      <th className="py-1.5 px-2.5">After</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {prev.changes.map((chg, idx) => (
                                      <tr key={idx}>
                                        <td className="py-1.5 px-2.5 font-semibold text-slate-800 whitespace-nowrap">
                                          {chg.field}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-slate-500">
                                          {chg.before}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2.5 font-bold ${
                                            isDestructive ? "text-rose-700" : "text-[#244B3C]"
                                          }`}
                                        >
                                          {chg.after}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {entry.actionError && (
                              <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-start gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{entry.actionError}</span>
                              </div>
                            )}

                            {/* Green Confirmation Badge & Optional 1-Tap WhatsApp Alert Buttons */}
                            {isConfirmed && (
                              <div className="space-y-2">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Live ERP &amp; Database Synced</span>
                                </div>

                                {alertsWithPhone.length > 0 && (
                                  <div className="pt-1 space-y-1.5">
                                    <p className="text-[11px] font-bold text-slate-700">
                                      Send Absent Alert on WhatsApp:
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      {alertsWithPhone.map((al) => (
                                        <button
                                          key={al.admissionNo}
                                          type="button"
                                          onClick={() => openWhatsAppAlert(al)}
                                          className="px-2.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-xs"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" />
                                          <span>{al.studentName}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Confirm / Cancel Buttons */}
                            {(status === "pending" || isConfirming) && (
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleCancelAction(entry.id)}
                                  className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isConfirming}
                                  onClick={() => handleConfirmAction(entry.id)}
                                  className={`flex-1 py-2 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 ${
                                    isDestructive
                                      ? "bg-rose-600 hover:bg-rose-700"
                                      : "bg-[#244B3C] hover:opacity-95"
                                  }`}
                                >
                                  {isConfirming ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Applying...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Confirm &amp; Apply</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // Standard Data Answer Bubble
                  const ans = entry.answer;
                  const hasTable =
                    Boolean(ans?.columns?.length) && Boolean(ans?.rows?.length);
                  const hasHighlights = Boolean(ans?.highlights?.length);
                  const canExport = hasTable || hasHighlights;

                  return (
                    <div key={entry.id} className="flex justify-start">
                      <div className="w-full max-w-[95%] bg-white border border-slate-200 rounded-2xl rounded-bl-sm p-3.5 shadow-sm space-y-3 text-xs">
                        <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                          {entry.text}
                        </p>

                        {/* KPI Highlight Pills */}
                        {hasHighlights && (
                          <div className="flex flex-wrap gap-1.5">
                            {ans!.highlights.map((hl, idx) => (
                              <div
                                key={idx}
                                className="px-2.5 py-1.5 rounded-xl bg-[#FDF6EC] border border-amber-200/80"
                              >
                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block leading-none">
                                  {hl.label}
                                </span>
                                <span className="text-xs font-extrabold text-[#244B3C] mt-0.5 block">
                                  {hl.value}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Compact Horizontally Scrollable Table */}
                        {hasTable && (
                          <div className="border border-slate-200 rounded-xl overflow-x-auto">
                            <table className="w-full text-[11px] text-left">
                              <thead className="bg-[#244B3C] text-white text-[10px] uppercase">
                                <tr>
                                  {ans!.columns.map((col, idx) => (
                                    <th
                                      key={idx}
                                      className="py-2 px-2.5 whitespace-nowrap font-bold"
                                    >
                                      {col}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ans!.rows.map((row, rIdx) => (
                                  <tr
                                    key={rIdx}
                                    className={
                                      rIdx % 2 === 0 ? "bg-white" : "bg-slate-50/70"
                                    }
                                  >
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className={`py-1.5 px-2.5 whitespace-nowrap ${
                                          cIdx === 0
                                            ? "font-semibold text-slate-900"
                                            : "text-slate-700"
                                        }`}
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* 1-Tap Export CSV / Print PDF */}
                        {canExport && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={exportingId === `${entry.id}_csv`}
                              onClick={() => handleExportCsv(entry)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {exportingId === `${entry.id}_csv` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5 text-[#244B3C]" />
                              )}
                              <span>Export CSV</span>
                            </button>
                            <button
                              type="button"
                              disabled={exportingId === `${entry.id}_pdf`}
                              onClick={() => handleExportPdf(entry)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#FDF6EC] hover:bg-amber-50 border border-amber-200 text-[#244B3C] text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {exportingId === `${entry.id}_pdf` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-amber-700" />
                              )}
                              <span>Print PDF</span>
                            </button>
                          </div>
                        )}

                        {/* Optional 1-Tap Phone Sync Action after Photo Verification */}
                        {ans?.phone_sync_preview && (
                          <div className="pt-0.5">
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() => appendAssistantPayload(ans.phone_sync_preview!)}
                              className="w-full py-2 px-3 rounded-xl bg-[#244B3C] hover:opacity-95 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                              <span>Update mismatched/missing phone numbers from this photo</span>
                            </button>
                          </div>
                        )}

                        {/* Suggested Follow-up Chips */}
                        {ans?.suggested_followups &&
                          ans.suggested_followups.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                              {ans.suggested_followups.map((fup, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => submitPrompt(fup)}
                                  className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-[#FDF6EC] border border-slate-200 hover:border-amber-300 text-[#244B3C] text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  {fup}
                                </button>
                              ))}
                            </div>
                          )}
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs text-slate-600 flex items-center gap-2 shadow-sm">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#244B3C]" />
                      <span>
                        {sendingMode === "scan"
                          ? "Scanning register photo..."
                          : sendingMode === "voice"
                            ? "Transcribing voice & checking ERP..."
                            : "Checking live ERP records..."}
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Hidden Camera & Gallery File Inputs */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleScanFileSelected}
                className="hidden"
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={handleScanFileSelected}
                className="hidden"
              />

              {/* Clean Light Input Bar with Camera/Gallery Scan & Voice-to-ERP Mic */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitPrompt(inputValue);
                }}
                style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
                className="bg-white border-t border-slate-200 px-3 pt-2.5 shrink-0 space-y-2"
              >
                {/* Inline Microphone Permission Notice (Light Theme) */}
                {micErrorMsg && (
                  <div className="flex items-start justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px]">
                    <div className="flex items-start gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>{micErrorMsg}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMicErrorMsg(null)}
                      aria-label="Dismiss microphone notice"
                      className="text-amber-700 hover:text-amber-950 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Compact Thumbnail Preview Strip for Selected Register Photo */}
                {pendingScanImage && (
                  <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-[#FDF6EC] border border-amber-200">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={pendingScanImage.previewUrl}
                        alt="Register preview"
                        className="w-11 h-11 rounded-lg object-cover border border-amber-300 shrink-0 bg-white"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[#244B3C] truncate">
                          Photo Ready ({pendingScanImage.sizeKb} KB)
                        </p>
                        <p className="text-[10px] text-slate-600 truncate">
                          Ask to check names/phones, mark attendance, or enter marks
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearPendingScanImage}
                      aria-label="Remove register photo"
                      className="w-7 h-7 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {isRecording ? (
                  <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-300 rounded-2xl px-3 py-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      <span className="text-xs font-bold text-rose-800 truncate">
                        Listening {formatTimer(recordingSeconds)} / 0:45...
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={cancelVoiceRecording}
                        className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={stopAndSendVoiceRecording}
                        className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 shadow-xs"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative flex items-center gap-1.5 bg-[#F8FAFC] border border-slate-300 focus-within:border-[#244B3C] focus-within:bg-white rounded-2xl px-2 py-1.5 transition-all">
                    {/* Camera / Gallery Picker Menu */}
                    <div ref={scanMenuRef} className="relative flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={isSending || isCompressingImage}
                        onClick={() => setShowScanMenu((v) => !v)}
                        title="Scan Attendance or Marks Register"
                        aria-label="Scan Register Photo"
                        className="w-8 h-8 rounded-xl bg-white hover:bg-[#FDF6EC] border border-slate-200 text-slate-700 hover:text-[#244B3C] flex items-center justify-center transition-colors disabled:opacity-40"
                      >
                        {isCompressingImage ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#244B3C]" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isSending || isCompressingImage}
                        onClick={startVoiceRecording}
                        title="Speak in English, Telugu, or Tenglish"
                        aria-label="Voice Command"
                        className="w-8 h-8 rounded-xl bg-white hover:bg-amber-50 border border-slate-200 text-slate-700 hover:text-amber-700 flex items-center justify-center transition-colors disabled:opacity-40"
                      >
                        <Mic className="w-4 h-4" />
                      </button>

                      {showScanMenu && (
                        <div className="absolute bottom-11 left-0 z-20 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setShowScanMenu(false);
                              cameraInputRef.current?.click();
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-[#FDF6EC] text-left text-xs font-semibold text-slate-800 flex items-center gap-2 transition-colors"
                          >
                            <Camera className="w-3.5 h-3.5 text-[#244B3C]" />
                            <span>Take Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowScanMenu(false);
                              galleryInputRef.current?.click();
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-[#FDF6EC] text-left text-xs font-semibold text-slate-800 flex items-center gap-2 transition-colors"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-amber-700" />
                            <span>Upload from Gallery</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <input
                      type="text"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      disabled={isSending}
                      placeholder={
                        pendingScanImage
                          ? "Hint: e.g. '10th A Maths FA1'..."
                          : "Ask in English, Telugu, or Tenglish..."
                      }
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm py-1.5 px-1 text-slate-900 placeholder-slate-400 outline-none"
                    />

                    <button
                      type="submit"
                      disabled={(!inputValue.trim() && !pendingScanImage) || isSending || isCompressingImage}
                      aria-label="Send message"
                      className="w-9 h-9 rounded-xl bg-[#244B3C] hover:opacity-95 disabled:opacity-35 text-white flex items-center justify-center shrink-0 transition-opacity"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
