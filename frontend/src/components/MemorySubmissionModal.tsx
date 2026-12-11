import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Upload, CheckCircle, AlertCircle, Sparkles } from "lucide-react";
import { submitGalleryMemory, getBackendUrl } from "@/lib/firebase";

interface MemorySubmissionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PREDEFINED_ASSETS = [
  { id: "campus", label: "Campus Building", path: "/assets/images/placeholder.jpg", icon: "🏫" },
  { id: "classroom", label: "Smart Classroom", path: "/assets/images/student1.jpg", icon: "📚" },
  { id: "science_lab", label: "Science Lab", path: "/assets/images/student2.jpg", icon: "🔬" },
  { id: "sports_ground", label: "Sports Ground", path: "/assets/images/student3.jpg", icon: "⚽" }
];

export function MemorySubmissionModal({ isOpen, onClose }: MemorySubmissionModalProps) {
  const [fullName, setFullName] = useState("");
  const [relationshipOrBatch, setRelationshipOrBatch] = useState("");
  const [memoryProse, setMemoryProse] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState("/assets/images/placeholder.jpg");
  const [customPhotoName, setCustomPhotoName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error" | null; message: string }>({
    type: null,
    message: ""
  });

  const readFileAsBase64StreamLoop = async (file: File): Promise<string> => {
    const chunkSize = 64 * 1024; // 64KB chunks
    let offset = 0;
    const chunks: string[] = [];
    
    while (offset < file.size) {
      const slice = file.slice(offset, offset + chunkSize);
      const chunkBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const resultStr = reader.result as string;
          const commaIndex = resultStr.indexOf(",");
          resolve(commaIndex !== -1 ? resultStr.substring(commaIndex + 1) : resultStr);
        };
        reader.onerror = reject;
        reader.readAsDataURL(slice);
      });
      chunks.push(chunkBase64);
      offset += chunkSize;
    }
    
    const fullBase64 = chunks.join("");
    return `data:${file.type};base64,${fullBase64}`;
  };

  const fetchAndConvertToBase64 = async (path: string): Promise<string> => {
    try {
      const response = await fetch(path);
      const blob = await response.blob();
      const file = new File([blob], "asset.jpg", { type: blob.type });
      return await readFileAsBase64StreamLoop(file);
    } catch (e) {
      console.error("Failed to convert predefined asset to base64", e);
      return path; // fallback
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setStatus({ type: "error", message: "File size exceeds 2MB limit." });
        return;
      }
      setCustomPhotoName(file.name);
      try {
        const base64Data = await readFileAsBase64StreamLoop(file);
        setSelectedPhoto(base64Data);
      } catch (err: any) {
        setStatus({ type: "error", message: "Failed to read file: " + err.message });
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !memoryProse.trim()) {
      setStatus({ type: "error", message: "Please fill in all required fields." });
      return;
    }

    setIsSubmitting(true);
    setStatus({ type: null, message: "" });

    try {
      let finalImage = selectedPhoto;
      if (finalImage && !finalImage.startsWith("data:")) {
        finalImage = await fetchAndConvertToBase64(finalImage);
      }

      const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
      const payload = {
        id: `mem_${Date.now()}`,
        name: fullName,
        relationship: relationshipOrBatch,
        text: memoryProse,
        image: finalImage,
        status: "pending"
      };

      const response = await fetch(`${SERVER_BASE_URL}/api/memories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error("Failed to submit memory to the server.");
      }

      setStatus({
        type: "success",
        message: "Your memory has been shared successfully and sent for review!"
      });

      // Clear form and close
      setTimeout(() => {
        setFullName("");
        setRelationshipOrBatch("");
        setMemoryProse("");
        setSelectedPhoto("/assets/images/placeholder.jpg");
        setCustomPhotoName("");
        setStatus({ type: null, message: "" });
        onClose();
      }, 2500);

    } catch (error: any) {
      setStatus({
        type: "error",
        message: error.message || "Something went wrong. Please try again."
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/80 backdrop-blur-md">
          {/* Backdrop Closer */}
          <div className="absolute inset-0 cursor-default" onClick={onClose} />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="relative bg-slate-905 border border-slate-800 rounded-3xl p-6 md:p-8 w-full max-w-md shadow-2xl z-10 flex flex-col gap-5 text-left text-slate-100 max-h-[90vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-xl">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-bold text-white leading-tight">Share Your Memory</h3>
                  <p className="text-[10px] text-slate-400 mt-0.5">Publish your school days story & campus photos</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800/50 rounded-xl transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              {/* Full Name */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-slate-350">
                  Full Name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-xs text-slate-100 outline-none transition-all"
                />
              </div>

              {/* Relationship or Batch Year */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-slate-350">
                  Relationship / Batch Year (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Alumni 2018 / Parent of Class 5 student"
                  value={relationshipOrBatch}
                  onChange={(e) => setRelationshipOrBatch(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-xs text-slate-100 outline-none transition-all"
                />
              </div>

              {/* Memory Prose */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-slate-350">
                  Your Memory <span className="text-red-400">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="Tell us your favorite memories, lessons learned, or stories at Vijaya Bharathi English Medium School..."
                  value={memoryProse}
                  onChange={(e) => setMemoryProse(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-850 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 rounded-xl text-xs text-slate-100 leading-relaxed outline-none transition-all resize-none"
                />
              </div>

              {/* Localized Image Picker */}
              <div className="flex flex-col gap-2">
                <label className="text-[11px] font-semibold text-slate-350">
                  Attach Campus Photo
                </label>
                
                {/* Predefined selection */}
                <div className="grid grid-cols-4 gap-2">
                  {PREDEFINED_ASSETS.map((asset) => {
                    const isSelected = selectedPhoto === asset.path;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          setSelectedPhoto(asset.path);
                          setCustomPhotoName("");
                        }}
                        className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all bg-slate-950 ${
                          isSelected
                            ? "border-amber-500 bg-amber-500/5 text-amber-400"
                            : "border-slate-850 text-slate-500 hover:border-slate-800 hover:text-slate-400"
                        }`}
                      >
                        <span className="text-xl mb-1">{asset.icon}</span>
                        <span className="text-[8px] font-medium leading-tight truncate w-full">{asset.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Upload Custom photo button */}
                <div className="flex items-center gap-3 mt-1 bg-slate-950 border border-slate-850 rounded-xl p-3">
                  <div className="flex-grow min-w-0">
                    <p className="text-[9px] text-slate-500">Or upload your own picture</p>
                    <p className="text-[11px] text-slate-300 truncate mt-0.5">
                      {customPhotoName || "No file selected"}
                    </p>
                  </div>
                  <label className="cursor-pointer bg-slate-900 hover:bg-slate-850 border border-slate-800 text-slate-200 font-bold py-1.5 px-3 rounded-lg text-[10px] flex items-center gap-1.5 shrink-0 transition-all">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose File</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Status Message */}
              {status.message && (
                <div
                  className={`p-3 rounded-xl text-[11px] border flex items-center gap-2 ${
                    status.type === "success"
                      ? "bg-emerald-950/30 border-emerald-900/30 text-emerald-400"
                      : "bg-rose-950/30 border-rose-900/30 text-rose-400"
                  }`}
                >
                  {status.type === "success" ? (
                    <CheckCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <p>{status.message}</p>
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center gap-3 mt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-850 text-white text-xs font-semibold rounded-xl border border-slate-800 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || status.type === "success"}
                  className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl shadow-lg shadow-amber-500/10 flex items-center justify-center gap-1.5 transition-all"
                >
                  {isSubmitting ? "Submitting..." : "Submit Story"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
