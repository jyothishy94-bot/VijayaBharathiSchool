import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, X, Send, Sparkles, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBackendUrl } from "@/lib/firebase";

interface Message {
  role: "user" | "assistant";
  text: string;
}

export function ChatAssistant() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      text: "Hello! I am the official AI guide for Vijaya Bharathi High School. How can I help you with admissions, school timings, or facilities today?"
    }
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the bottom when messages update or open state changes
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || isSending) return;

    const userText = inputValue.trim();
    setInputValue("");
    setErrorMsg("");
    setMessages((prev) => [...prev, { role: "user", text: userText }]);
    setIsSending(true);

    // Call Flask Backend Chat API dynamically resolved
    const backendUrl = getBackendUrl("/api/chat");
    try {
      const response = await fetch(backendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: userText }),
      });

      if (!response.ok) {
        throw new Error(`Server returned status: ${response.status}`);
      }

      const data = await response.json();
      if (data.response) {
        setMessages((prev) => [...prev, { role: "assistant", text: data.response }]);
      } else if (data.error) {
        throw new Error(data.error);
      } else {
        throw new Error("Invalid response payload from server.");
      }
    } catch (err: any) {
      console.error("Chatbot transmission error:", err);
      setErrorMsg("Sorry, I could not connect to the school assistant. Please try again.");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "That information is not available on the website. Please contact the school office directly at +91 8571 223047 for assistance."
        }
      ]);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end">
      {/* Floating Chat Window */}
      {isOpen && (
        <div className="w-80 sm:w-96 h-[450px] bg-slate-950 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden mb-4 animate-in slide-in-from-bottom duration-300">
          {/* Header */}
          <div className="bg-[#0d47a1] p-4 text-white flex items-center justify-between border-b border-[#0a3d8c]">
            <div className="flex items-center gap-2">
              <div className="p-1 bg-amber-500 rounded-lg text-slate-950">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider">VBHS AI Guide</h4>
                <p className="text-[10px] text-emerald-400 font-medium flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span> Online
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="p-1 hover:bg-white/10 rounded-lg text-white/80 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages Area */}
          <div className="flex-grow overflow-y-auto p-4 flex flex-col gap-3">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed ${
                  msg.role === "user"
                    ? "bg-[#0d47a1] text-white self-end rounded-br-none"
                    : "bg-slate-900 border border-slate-850 text-slate-200 self-start rounded-bl-none"
                }`}
              >
                {msg.text}
              </div>
            ))}
            {isSending && (
              <div className="bg-slate-900 border border-slate-850 text-slate-350 self-start rounded-2xl rounded-bl-none p-3 text-xs flex items-center gap-1.5 max-w-[85%]">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:0.2s]"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:0.4s]"></span>
              </div>
            )}
            {errorMsg && (
              <div className="text-[10px] text-rose-400 flex items-center gap-1 self-center bg-rose-950/20 border border-rose-900/30 px-3 py-1.5 rounded-full">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Form Input */}
          <form onSubmit={handleSend} className="p-3 border-t border-slate-850 bg-slate-950/40">
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1 focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500 transition-all">
              <input
                type="text"
                placeholder="Ask about school hours, events..."
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                disabled={isSending}
                className="flex-grow bg-transparent text-xs py-1.5 text-slate-100 placeholder-slate-500 outline-none"
              />
              <button
                type="submit"
                disabled={!inputValue.trim() || isSending}
                className="p-1 text-amber-500 hover:text-amber-400 disabled:opacity-30 disabled:hover:text-amber-500 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Floating Chat Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="h-12 w-12 bg-[#0d47a1] text-white hover:bg-[#0a3d8c] rounded-full shadow-2xl flex items-center justify-center border border-[#0a3d8c] hover:scale-105 active:scale-95 transition-all duration-200"
        aria-label="Ask school assistant"
      >
        {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
      </button>
    </div>
  );
}
