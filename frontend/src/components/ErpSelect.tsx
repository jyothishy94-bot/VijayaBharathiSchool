import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ErpSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  disabled?: boolean;
}

export interface ErpSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ErpSelectOption[];
  placeholder?: string;
  label?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Sleek, bright LEAP-style custom dropdown/bottom-sheet picker component
 * replacing native Android `<select>` popups across the ERP APK.
 */
export function ErpSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  label,
  searchable,
  searchPlaceholder = "Search options...",
  disabled = false,
  className,
  ariaLabel,
}: ErpSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const showSearch = searchable ?? options.length > 7;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.subtitle || ""} ${opt.badge || ""} ${opt.value}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  // Lock body scroll and handle Escape key while sheet is open
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    // Scroll active option into view after portal mounts
    const raf = window.requestAnimationFrame(() => {
      selectedRowRef.current?.scrollIntoView({ block: "nearest" });
    });

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const handleOpen = () => {
    if (disabled) return;
    setQuery("");
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
    setQuery("");
  };

  const handleSelect = (opt: ErpSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    handleClose();
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        aria-label={ariaLabel || label || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 flex items-center justify-between gap-2 text-left transition-all active:scale-[0.99] focus:border-[#244B3C] outline-none disabled:opacity-50 disabled:cursor-not-allowed",
          open && "border-[#244B3C] ring-2 ring-[#244B3C]/10",
          className
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0 flex-1">
          {selectedOption ? (
            <>
              {selectedOption.badge && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#FDF6EC] border border-amber-200/80 text-[11px] font-bold text-[#244B3C] shrink-0">
                  {selectedOption.badge}
                </span>
              )}
              <span className="truncate">{selectedOption.label}</span>
            </>
          ) : (
            <span className="truncate text-slate-400 font-medium">
              {placeholder}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150",
            open && "rotate-180 text-[#244B3C]"
          )}
        />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={label || placeholder || "Select option"}
            onClick={(e) => {
              if (e.target === e.currentTarget) handleClose();
            }}
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-[2px] sm:p-4 animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl max-h-[70vh] flex flex-col shadow-xl border border-slate-100 overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
            >
              {/* Subtle drag-handle pill */}
              <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto mt-2.5 shrink-0" />

              {/* Compact sheet header */}
              <div className="px-4 pt-2.5 pb-3 flex items-center justify-between gap-3 border-b border-slate-100 shrink-0">
                <h3 className="font-serif font-bold text-base text-[#1E293B] truncate">
                  {label || placeholder || "Select Option"}
                </h3>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close picker"
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-600 flex items-center justify-center shrink-0 transition-all"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Optional light search input */}
              {showSearch && (
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-100 shrink-0">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={searchPlaceholder}
                      className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 focus:border-[#244B3C] rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery("")}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Clean scrollable option rows */}
              <div
                role="listbox"
                className="overflow-y-auto overscroll-contain divide-y divide-slate-100"
              >
                {filteredOptions.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-slate-500">
                    No matching options found.
                  </div>
                ) : (
                  filteredOptions.map((opt) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        ref={isSelected ? selectedRowRef : undefined}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onClick={() => handleSelect(opt)}
                        className={cn(
                          "w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed",
                          isSelected
                            ? "bg-[#244B3C]/[0.08]"
                            : "bg-white hover:bg-slate-50 active:bg-slate-100"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {opt.badge && (
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-lg text-xs font-bold shrink-0",
                                isSelected
                                  ? "bg-[#244B3C] text-white"
                                  : "bg-[#FDF6EC] text-[#244B3C] border border-amber-200/80"
                              )}
                            >
                              {opt.badge}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                "text-[15px] leading-snug truncate",
                                isSelected
                                  ? "font-bold text-[#244B3C]"
                                  : "font-medium text-slate-800"
                              )}
                            >
                              {opt.label}
                            </p>
                            {opt.subtitle && (
                              <p className="text-xs text-slate-500 mt-0.5 truncate">
                                {opt.subtitle}
                              </p>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <span className="w-6 h-6 rounded-full bg-[#244B3C] text-white flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
