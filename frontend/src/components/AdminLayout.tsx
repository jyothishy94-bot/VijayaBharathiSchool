import React, { useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { Users, Armchair, Shield, Sparkles, Cloud, Wifi, MessageSquare, Mail, Settings } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { useToast } from "@/hooks/use-toast";
import { subscribeToAdmissions, subscribeToContactMessages } from "@/lib/firebase";

interface AdminLayoutProps {
  children: React.ReactNode;
}

// Programmatically synthesize a pleasant double-beep notification sound (works completely offline)
const playNotificationSound = () => {
  try {
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    
    // First beep
    const osc1 = audioCtx.createOscillator();
    const gain1 = audioCtx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5 note
    gain1.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain1.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.15);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start();
    osc1.stop(audioCtx.currentTime + 0.15);

    // Second beep (slightly higher pitch, slightly delayed)
    setTimeout(() => {
      const osc2 = audioCtx.createOscillator();
      const gain2 = audioCtx.createGain();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(880, audioCtx.currentTime); // A5 note
      gain2.gain.setValueAtTime(0.08, audioCtx.currentTime);
      gain2.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.2);
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.start();
      osc2.stop(audioCtx.currentTime + 0.2);
    }, 120);
  } catch (error) {
    console.warn("AudioContext block or error playing notification sound:", error);
  }
};

// Schedule a native local notification alert on Android/iOS
const triggerNativeNotification = async (title: string, body: string) => {
  if (Capacitor.isNativePlatform()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === "granted") {
        await LocalNotifications.schedule({
          notifications: [
            {
              title,
              body,
              id: Math.floor(Math.random() * 1000000),
              schedule: { at: new Date(Date.now() + 100) },
              actionTypeId: "OPEN_APP",
            }
          ]
        });
      } else {
        const requestStatus = await LocalNotifications.requestPermissions();
        if (requestStatus.display === "granted") {
          await LocalNotifications.schedule({
            notifications: [
              {
                title,
                body,
                id: Math.floor(Math.random() * 1000000),
                schedule: { at: new Date(Date.now() + 100) },
                actionTypeId: "OPEN_APP",
              }
            ]
          });
        }
      }
    } catch (error) {
      console.warn("Failed to schedule local notification:", error);
    }
  }
};

export function AdminLayout({ children }: AdminLayoutProps) {
  const [location] = useLocation();
  const isNative = Capacitor.isNativePlatform();
  const { toast } = useToast();
  
  const admissionsLoaded = useRef(false);
  const messagesLoaded = useRef(false);
  const prevAdmissionsCount = useRef(0);
  const prevMessagesCount = useRef(0);

  // Request notifications permissions on startup for native app
  useEffect(() => {
    const checkAndRequestPerms = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          const status = await LocalNotifications.checkPermissions();
          if (status.display !== "granted") {
            await LocalNotifications.requestPermissions();
          }
        } catch (e) {
          console.warn("Could not request notification permissions:", e);
        }
      }
    };
    checkAndRequestPerms();
  }, []);

  useEffect(() => {
    // 1. Subscribe to Admissions and alert on new ones
    const unsubscribeAdmissions = subscribeToAdmissions((data) => {
      if (!admissionsLoaded.current) {
        prevAdmissionsCount.current = data.length;
        admissionsLoaded.current = true;
        return;
      }

      if (data.length > prevAdmissionsCount.current) {
        // A new admission has been added
        const newAdmission = data[0]; // admissions are sorted desc by submissionDate
        if (newAdmission) {
          toast({
            title: "🔔 New Student Admission Inquiry",
            description: `${newAdmission.studentName} has applied for ${newAdmission.grade}.`,
          });
          playNotificationSound();
          triggerNativeNotification(
            "🔔 New Student Admission Inquiry",
            `${newAdmission.studentName} has applied for ${newAdmission.grade}.`
          );
        }
      }
      prevAdmissionsCount.current = data.length;
    });

    // 2. Subscribe to Contact Messages and alert on new ones
    const unsubscribeMessages = subscribeToContactMessages((data) => {
      if (!messagesLoaded.current) {
        prevMessagesCount.current = data.length;
        messagesLoaded.current = true;
        return;
      }

      if (data.length > prevMessagesCount.current) {
        // A new message has been added
        const newMessage = data[0]; // messages are sorted desc by timestamp
        if (newMessage) {
          toast({
            title: "📩 New Website Message",
            description: `From ${newMessage.name}: "${newMessage.subject || "No Subject"}"`,
          });
          playNotificationSound();
          triggerNativeNotification(
            "📩 New Website Message",
            `From ${newMessage.name}: "${newMessage.subject || "No Subject"}"`
          );
        }
      }
      prevMessagesCount.current = data.length;
    });

    return () => {
      unsubscribeAdmissions();
      unsubscribeMessages();
    };
  }, [toast]);

  const navItems = [
    {
      label: "Admissions",
      path: isNative ? "/" : "/admin",
      icon: Users,
    },
    {
      label: "Seats",
      path: isNative ? "/seats" : "/admin/seats",
      icon: Armchair,
    },
    {
      label: "Messages",
      path: isNative ? "/messages" : "/admin/messages",
      icon: Mail,
    },
    {
      label: "Chat Settings",
      path: isNative ? "/chat-settings" : "/admin/chat-settings",
      icon: MessageSquare,
    },
    {
      label: "App Settings",
      path: isNative ? "/settings" : "/admin/settings",
      icon: Settings,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row antialiased select-none font-sans">
      {/* Sidebar for Desktop/Tablet */}
      <aside className="hidden md:flex md:w-64 flex-col bg-slate-900/60 backdrop-blur-md border-r border-slate-800 p-6 gap-8 shrink-0">
        {/* Brand Header */}
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-tr from-amber-500 to-amber-300 rounded-xl shadow-lg shadow-amber-500/20 text-slate-950">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-bold text-lg tracking-tight bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
              VBHS Admin
            </h1>
            <p className="text-xs text-slate-400 flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-400" /> Backend Panel
            </p>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="flex flex-col gap-1.5 flex-grow">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location === item.path;
            return (
              <Link key={item.path} href={item.path}>
                <div
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer transition-all duration-200 ${
                    isActive
                      ? "bg-amber-500 text-slate-950 font-semibold shadow-lg shadow-amber-500/15"
                      : "text-slate-400 hover:text-white hover:bg-slate-800/50"
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </div>
              </Link>
            );
          })}
        </nav>

        {/* Footer / System Status */}
        <div className="border-t border-slate-800 pt-4 flex flex-col gap-2 text-xs text-slate-400">
          <div className="flex items-center gap-2 justify-between">
            <span className="flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-emerald-400" /> Firebase Connected
            </span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          </div>
          <div className="flex items-center gap-2 justify-between">
            <span className="flex items-center gap-1.5">
              <Wifi className="w-3.5 h-3.5 text-sky-400" /> APK Device Sync
            </span>
            <span className="text-slate-500 font-mono">v1.0.0</span>
          </div>
        </div>
      </aside>

      {/* Main Panel Area */}
      <div className="flex-grow flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Header Bar for Mobile (Header title + Status info) */}
        <header className="md:hidden flex items-center justify-between px-4 py-4 bg-slate-900/60 backdrop-blur-md border-b border-slate-850">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-gradient-to-tr from-amber-500 to-amber-300 rounded-lg text-slate-950">
              <Shield className="w-5 h-5" />
            </div>
            <span className="font-bold tracking-tight text-white">VBHS Admin</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-950/30 px-2 py-1 rounded-full border border-emerald-900/30">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>Cloud Live</span>
          </div>
        </header>

        {/* Content Container */}
        <main className="flex-grow p-4 md:p-8 overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Navigation Bottom Bar for Mobile viewports */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-slate-900/90 backdrop-blur-lg border-t border-slate-800 flex justify-around items-center z-50">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = location === item.path;
          return (
            <Link key={item.path} href={item.path} className="flex-1">
              <div
                className={`flex flex-col items-center justify-center gap-1 py-1 cursor-pointer transition-all duration-200 ${
                  isActive ? "text-amber-400" : "text-slate-400"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium">{item.label}</span>
              </div>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
