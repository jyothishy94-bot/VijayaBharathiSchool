import React, { useState, useEffect } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Megaphone, 
  Calendar, 
  FileText, 
  Download, 
  ArrowRight, 
  Clock, 
  BookOpen, 
  GraduationCap, 
  Award,
  BookMarked,
  Armchair,
  MapPin,
  Navigation,
  ExternalLink
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CAMPUS_LOCATION } from "@/lib/campusLocation";
import { subscribeToSeatsMap, SchoolSeatsConfig, getBackendUrl, fetchNotices, SchoolNotice } from "@/lib/firebase";

// Carousel Images (Labs, Classrooms, Playgrounds, Library)
const SLIDER_IMAGES = [
  {
    url: "/assets/images/slide1.jpg",
    caption: "State-of-the-Art Smart Classrooms"
  },
  {
    url: "/assets/images/slide2.jpg",
    caption: "Fully Equipped Modern Science Laboratory"
  },
  {
    url: "/assets/images/slide3.jpg",
    caption: "Active Sports and Outdoor Playground Facilities"
  },
  {
    url: "/assets/images/slide4.jpg",
    caption: "Central Library with 5,000+ reference volumes"
  }
];

export default function Home() {
  // Notices state from live backend API
  const [notices, setNotices] = useState<SchoolNotice[]>([]);
  const [loadingNotices, setLoadingNotices] = useState(true);
  const [seatsMap, setSeatsMap] = useState<SchoolSeatsConfig>({});
  const [iitSeatsMap, setIITSeatsMap] = useState<any>({});

  // Subscribe to real-time seat configuration map
  useEffect(() => {
    const unsubscribe = subscribeToSeatsMap((config) => {
      setSeatsMap(config);
    });
    return () => unsubscribe();
  }, []);

  // Fetch real-time IIT seat configuration map
  useEffect(() => {
    let active = true;
    const fetchIIT = async () => {
      try {
        const response = await fetch(getBackendUrl("/api/settings/iit-seats"));
        if (response.ok && active) {
          const data = await response.json();
          setIITSeatsMap(data);
        }
      } catch (e) {
        console.warn("Failed to fetch IIT seats:", e);
      }
    };
    fetchIIT();
    const interval = setInterval(fetchIIT, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Slider state
  const [sliderIndex, setSliderIndex] = useState(0);

  // Countdown timer state (School Term Reopening Countdown)
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0 });

  // Fetch notices live from backend (/api/notices)
  useEffect(() => {
    let active = true;
    const loadLiveNotices = async () => {
      try {
        const data = await fetchNotices();
        if (active) {
          setNotices(data);
        }
      } catch (err) {
        console.warn("Could not load live notices:", err);
      } finally {
        if (active) {
          setLoadingNotices(false);
        }
      }
    };

    loadLiveNotices();
    const interval = setInterval(loadLiveNotices, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Auto-play Image Slider (5-second intervals)
  useEffect(() => {
    const timer = setInterval(() => {
      setSliderIndex((prev) => (prev + 1) % SLIDER_IMAGES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Countdown calculations
  useEffect(() => {
    const targetDate = new Date("2026-07-15T08:30:00").getTime();
    
    const updateCountdown = () => {
      const now = new Date().getTime();
      const diff = targetDate - now;
      
      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0 });
      } else {
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        setTimeLeft({ days, hours, minutes });
      }
    };
    
    updateCountdown();
    const interval = setInterval(updateCountdown, 60000); // Update every minute
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="w-full bg-[#f8fafc]">
      {/* Visual Branding Sub-Header (Blue/Gold Banner) */}
      <div className="bg-[#0d47a1] text-white py-6 border-b border-[#0a3d8c] shadow-sm">
        <div className="container mx-auto px-4 md:px-6 flex flex-col md:flex-row justify-between items-center gap-2">
          <div>
            <h2 className="text-xl md:text-2xl font-serif font-bold tracking-wide">
              Vijaya Bharathi English Medium School
            </h2>
            <p className="text-xs md:text-sm text-[#ffb300] font-bold tracking-widest uppercase mt-0.5">
              Shaping Minds, Building Futures &bull; Society Colony, Madanapalle
            </p>
          </div>
          <Link href="/admissions">
            <span className="cursor-pointer text-xs font-bold bg-[#ffb300] text-slate-950 px-3.5 py-1.5 rounded-full border border-[#e5a100] shadow hover:bg-amber-400 transition-colors uppercase tracking-wider">
              Admissions Open 2026
            </span>
          </Link>
        </div>
      </div>

      {/* Main Split-Pane Section (65% / 35%) */}
      <div className="container mx-auto px-4 md:px-6 py-8">
        <div className="flex flex-col lg:flex-row gap-8">
          
          {/* LEFT WINDOW DISPLAY (65% Width) */}
          <main className="w-full lg:w-[65%] flex flex-col gap-8 min-w-0">
            
            {/* Hero Showcase Slider */}
            <section className="relative rounded-2xl overflow-hidden shadow-lg border border-slate-200 aspect-[16/9] bg-slate-900">
              <AnimatePresence mode="wait">
                <motion.div
                  key={sliderIndex}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.8 }}
                  className="absolute inset-0"
                >
                  <img
                    src={SLIDER_IMAGES[sliderIndex].url}
                    alt={SLIDER_IMAGES[sliderIndex].caption}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                  <div className="absolute bottom-4 left-4 right-4 text-white">
                    <p className="text-sm font-semibold tracking-wider text-[#ffb300] uppercase mb-1">
                      Campus Life Showcase
                    </p>
                    <h3 className="text-lg md:text-xl font-bold font-serif leading-tight">
                      {SLIDER_IMAGES[sliderIndex].caption}
                    </h3>
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Slider Dots */}
              <div className="absolute bottom-4 right-4 flex gap-1.5 z-10">
                {SLIDER_IMAGES.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setSliderIndex(i)}
                    className={`h-2.5 rounded-full transition-all duration-300 ${
                      sliderIndex === i ? "w-6 bg-[#ffb300]" : "w-2.5 bg-white/50"
                    }`}
                  />
                ))}
              </div>
            </section>

            {/* Founder's Desk Welcome Card */}
            <section className="bg-white rounded-2xl p-6 border-l-4 border-[#ffb300] shadow-sm border-y border-r border-slate-100 flex flex-col md:flex-row gap-6 items-start">
              <img
                src="/assets/images/principal.jpg"
                alt="Founder"
                className="w-24 h-24 md:w-32 md:h-32 object-cover rounded-xl border border-slate-200 shadow-sm shrink-0"
              />
              <div className="flex flex-col gap-2">
                <h3 className="text-xl font-bold font-serif text-[#0d47a1]">
                  Message from the Founder
                </h3>
                <p className="text-sm text-slate-500 italic font-semibold">
                  "Education is not the learning of facts, but the training of the mind to think."
                </p>
                <p className="text-sm text-slate-600 leading-relaxed mt-1">
                  Welcome to Vijaya Bharathi School. We believe that character building and academic discipline are the dual pillars of success. Our school offers a caring, structured environment where every child transitions smoothly into concepts of integrity, learning, and local community service.
                </p>
                <span className="text-xs font-bold text-slate-800 mt-2 block">
                  &mdash; N.Sethu, Founder
                </span>
              </div>
            </section>

            {/* Academic Structure Matrix */}
            <section className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <BookMarked className="w-5 h-5 text-[#0d47a1]" />
                <h3 className="text-xl font-bold font-serif text-[#0d47a1]">
                  Academic Divisions & Curricula
                </h3>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Primary Division Card */}
                <div className="bg-white p-5 rounded-2xl border border-slate-150 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-blue-50 text-[#0d47a1] rounded-lg">
                      <GraduationCap className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">Primary Curriculum</h4>
                      <p className="text-[10px] text-slate-400">Class 1 to Class 5</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Focuses on base level cognitive fluency, language fundamentals, mathematics, and basic sciences. Evaluated via structured, formative benchmarks.
                  </p>
                </div>

                {/* Secondary Division Card */}
                <div className="bg-white p-5 rounded-2xl border border-slate-150 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-amber-50 text-[#ffb300] rounded-lg">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">Secondary High School</h4>
                      <p className="text-[10px] text-slate-400">Class 6 to Class 10</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Strict SSC Board guidelines preparation. Advanced laboratory testing, computational literacy, mathematical theorems, and secondary physics labs.
                  </p>
                </div>
              </div>
            </section>

          </main>

          {/* PERSISTENT SIDEBAR ECOSYSTEM (35% Width) */}
          <aside className="w-full lg:w-[35%] flex flex-col gap-6 shrink-0">
            
            {/* Live Notice Board */}
            <section className="bg-white rounded-2xl border-t-4 border-[#ffb300] border-x border-b border-slate-100 p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0d47a1] uppercase tracking-wider flex items-center gap-1.5">
                  <Megaphone className="w-4 h-4 text-[#ffb300]" /> Live Notice Board
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              </div>

              {/* Notices List */}
              <div className="flex flex-col gap-3 max-h-[350px] overflow-y-auto pr-1">
                {loadingNotices ? (
                  <div className="text-xs text-slate-400 italic text-center py-4">
                    Fetching latest circulars...
                  </div>
                ) : notices.length > 0 ? (
                  notices.map((notice) => (
                    <div
                      key={notice.id}
                      className="p-3 bg-slate-50 border border-slate-100 hover:border-amber-200 rounded-xl flex flex-col gap-1 transition-colors"
                    >
                      <div className="flex justify-between items-center">
                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          ["EXAM", "URGENT"].includes((notice.category || "").toUpperCase())
                            ? "bg-red-100 text-red-700"
                            : (notice.category || "").toUpperCase() === "HOLIDAY"
                            ? "bg-amber-100 text-[#ffb300]"
                            : (notice.category || "").toUpperCase() === "GENERAL"
                            ? "bg-slate-200 text-slate-700"
                            : "bg-sky-100 text-sky-700"
                        }`}>
                          {notice.category}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {notice.date}
                        </span>
                      </div>
                      <h4 className="font-bold text-slate-800 text-xs mt-0.5">
                        {notice.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
                        {notice.content || notice.description}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-slate-400 text-center py-4">
                    No active notifications listed.
                  </div>
                )}
              </div>
          </section>

          {/* Live Seat Availability Panel */}
          <section className="bg-white rounded-2xl border-t-4 border-[#0d47a1] border-x border-b border-slate-100 p-5 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0d47a1] uppercase tracking-wider flex items-center gap-1.5">
                <Armchair className="w-4 h-4 text-[#ffb300]" /> Live Vacancy Matrix
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            </div>

            <div className="flex flex-col gap-2.5 max-h-[300px] overflow-y-auto pr-1">
              {Object.keys(seatsMap).length > 0 ? (
                <>
                  {Object.entries(seatsMap).map(([className, config]) => (
                    <div
                      key={className}
                      className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-100 hover:border-amber-200 rounded-xl transition-all"
                    >
                      <div className="flex flex-col text-left">
                        <span className="text-xs font-bold text-slate-800">{className}</span>
                        <span className="text-[10px] text-slate-450 mt-0.5">
                          {config.availableSeats > 0
                            ? `${config.availableSeats} vacancy seats`
                            : "No vacancy seats"}
                        </span>
                      </div>
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded ${
                        config.status === "Admissions Open" ? "bg-emerald-100 text-emerald-700" :
                        config.status === "Seats Filling Fast" ? "bg-amber-100 text-[#d97706]" :
                        "bg-rose-100 text-rose-700"
                      }`}>
                        {config.status}
                      </span>
                    </div>
                  ))}

                  {Object.entries(iitSeatsMap).map(([className, config]: [string, any]) => {
                    const total = config.total;
                    const allocated = config.allocated;
                    const available = Math.max(0, total - allocated);
                    const status = total <= allocated ? "House Full" : (total - allocated <= 5) ? "Seats Filling Fast" : "Admissions Open";

                    return (
                      <div
                        key={`${className}-iit`}
                        className="flex items-center justify-between p-2.5 bg-amber-50/40 border border-amber-100 hover:border-amber-300 rounded-xl transition-all"
                      >
                        <div className="flex flex-col text-left">
                          <span className="text-xs font-bold text-amber-900">{className} IIT</span>
                          <span className="text-[10px] text-amber-850 mt-0.5 font-medium">
                            {available > 0
                              ? `${available} vacancy seats`
                              : "No vacancy seats"}
                          </span>
                        </div>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded ${
                          status === "Admissions Open" ? "bg-emerald-100 text-emerald-700" :
                          status === "Seats Filling Fast" ? "bg-amber-100 text-[#d97706]" :
                          "bg-rose-100 text-rose-700"
                        }`}>
                          {status}
                        </span>
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="text-xs text-slate-400 italic text-center py-4">
                  Fetching live vacancy status...
                </div>
              )}
            </div>
          </section>

          {/* Quick Actions Portal */}
            <section className="bg-white rounded-2xl p-5 border border-slate-150 shadow-sm flex flex-col gap-3">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[#0d47a1]" /> Quick Administration Action
              </h4>
              
              <div className="flex flex-col gap-2">
                <Link href="/admissions" className="w-full">
                  <Button className="w-full bg-[#0d47a1] hover:bg-[#0a3d8c] text-white flex items-center justify-start gap-2.5 py-5 rounded-xl text-xs font-bold shadow-md shadow-blue-900/5 transition-all">
                    <FileText className="w-4 h-4 text-[#ffb300]" />
                    <span>Online Admission Inquiry</span>
                  </Button>
                </Link>

                <Link href="/contact" className="w-full">
                  <Button variant="outline" className="w-full border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-start gap-2.5 py-5 rounded-xl text-xs font-semibold transition-all">
                    <Download className="w-4 h-4 text-slate-400" />
                    <span>Download Academic Calendar</span>
                  </Button>
                </Link>
              </div>
            </section>

            {/* School Term Countdown Tracker */}
            <section className="bg-slate-900 text-white rounded-2xl p-5 border border-slate-800 shadow-lg flex flex-col gap-4 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#ffb300] opacity-5 blur-2xl rounded-full"></div>
              
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#ffb300]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Term 1 Commencement Countdown
                </h4>
              </div>

              {/* Countdown Numbers */}
              <div className="grid grid-cols-3 gap-2 text-center select-none">
                <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800">
                  <span className="text-xl md:text-2xl font-black text-[#ffb300] block tracking-tight font-mono">
                    {timeLeft.days}
                  </span>
                  <span className="text-[9px] text-slate-400 uppercase tracking-widest">Days</span>
                </div>
                <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800">
                  <span className="text-xl md:text-2xl font-black text-[#ffb300] block tracking-tight font-mono">
                    {timeLeft.hours}
                  </span>
                  <span className="text-[9px] text-slate-400 uppercase tracking-widest">Hours</span>
                </div>
                <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800">
                  <span className="text-xl md:text-2xl font-black text-[#ffb300] block tracking-tight font-mono">
                    {timeLeft.minutes}
                  </span>
                  <span className="text-[9px] text-slate-400 uppercase tracking-widest">Mins</span>
                </div>
              </div>
              
              <div className="text-[10px] text-slate-400 text-center">
                Target date: <span className="font-semibold text-slate-350">June 12, 2026, 08:30 AM</span>
              </div>
            </section>

          </aside>

        </div>

        {/* Campus Location & Interactive Map */}
        <section className="mt-6 bg-white rounded-2xl p-6 border border-slate-150 shadow-sm flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="p-2 bg-blue-50 text-[#0d47a1] rounded-lg shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold font-serif text-[#0d47a1]">
                  Campus Location &amp; Directions
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {CAMPUS_LOCATION.name} &bull; {CAMPUS_LOCATION.address}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 self-start sm:self-center">
              {CAMPUS_LOCATION.dmsCoords} &bull; {CAMPUS_LOCATION.decimalCoords}
            </span>
          </div>

          <div className="rounded-xl overflow-hidden border border-slate-200">
            <iframe
              src={CAMPUS_LOCATION.embedUrl}
              width="100%"
              height="300"
              style={{ border: 0 }}
              allowFullScreen
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              title={`${CAMPUS_LOCATION.name} - ${CAMPUS_LOCATION.address}`}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <p className="text-xs text-slate-500">
              {CAMPUS_LOCATION.address}
            </p>
            <a
              href={CAMPUS_LOCATION.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0d47a1] hover:bg-[#0a3d8c] text-white text-xs font-bold shadow-sm transition-colors shrink-0"
            >
              <Navigation className="w-3.5 h-3.5 text-[#ffb300]" />
              <span>Get Directions</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}