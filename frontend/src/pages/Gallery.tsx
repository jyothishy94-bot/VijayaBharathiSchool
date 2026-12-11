import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, ZoomIn, Upload } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";
import { MemorySubmissionModal } from "@/components/MemorySubmissionModal";
import { subscribeToAppSettings, getBackendUrl } from "@/lib/firebase";

const categories = ["All", "School Events", "Classrooms", "Labs", "Sports", "Cultural", "Campus"];

const images = [
  {
    src: "https://img.youtube.com/vi/FFHE5YwfyJE/maxresdefault.jpg",
    fallback: "https://img.youtube.com/vi/FFHE5YwfyJE/hqdefault.jpg",
    title: "Azadi Ka Amrit Mahotsav Celebration",
    category: "School Events",
    real: true,
  },
  {
    src: null,
    gradient: "from-blue-700 to-blue-900",
    label: "School Building",
    title: "School Campus",
    category: "Campus",
    icon: "🏫",
  },
  {
    src: null,
    gradient: "from-indigo-600 to-blue-800",
    label: "Smart Classrooms",
    title: "Smart Classroom",
    category: "Classrooms",
    icon: "📚",
  },
  {
    src: null,
    gradient: "from-cyan-600 to-teal-800",
    label: "Science Lab",
    title: "Science Laboratory",
    category: "Labs",
    icon: "🔬",
  },
  {
    src: null,
    gradient: "from-purple-600 to-indigo-800",
    label: "Computer Lab",
    title: "Computer Laboratory",
    category: "Labs",
    icon: "💻",
  },
  {
    src: null,
    gradient: "from-orange-500 to-amber-700",
    label: "Annual Day",
    title: "Annual Day 2025",
    category: "School Events",
    icon: "🎭",
  },
  {
    src: null,
    gradient: "from-green-600 to-emerald-800",
    label: "Playground",
    title: "School Playground",
    category: "Sports",
    icon: "⚽",
  },
  {
    src: null,
    gradient: "from-rose-600 to-pink-800",
    label: "Cultural Program",
    title: "Cultural Celebrations",
    category: "Cultural",
    icon: "🎨",
  },
  {
    src: null,
    gradient: "from-yellow-600 to-orange-700",
    label: "Sports Day",
    title: "Sports Day",
    category: "Sports",
    icon: "🏆",
  },
  {
    src: null,
    gradient: "from-teal-600 to-cyan-800",
    label: "Library",
    title: "School Library",
    category: "Campus",
    icon: "📖",
  },
  {
    src: null,
    gradient: "from-violet-600 to-purple-900",
    label: "Independence Day",
    title: "Independence Day",
    category: "School Events",
    icon: "🇮🇳",
  },
  {
    src: null,
    gradient: "from-sky-600 to-blue-800",
    label: "Republic Day",
    title: "Republic Day",
    category: "Cultural",
    icon: "🎉",
  },
];

export default function Gallery() {
  const [activeCategory, setActiveCategory] = useState("All");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [imgErrors, setImgErrors] = useState<Record<number, boolean>>({});
  const [isMemoryModalOpen, setIsMemoryModalOpen] = useState(false);
  const [approvePublicGalleryPosts, setApprovePublicGalleryPosts] = useState(true);
  const [approvedMemories, setApprovedMemories] = useState<any[]>([]);

  useEffect(() => {
    const unsubscribe = subscribeToAppSettings((settings) => {
      setApprovePublicGalleryPosts(settings.approvePublicGalleryPosts);
    });
    return unsubscribe;
  }, []);

  // Poll approved memories every 3 seconds for instant display updates
  useEffect(() => {
    const fetchApprovedMemories = async () => {
      try {
        const SERVER_BASE_URL = getBackendUrl("").replace(/\/$/, "");
        const response = await fetch(`${SERVER_BASE_URL}/api/memories/approved`);
        if (response.ok) {
          const data = await response.json();
          setApprovedMemories(data);
        }
      } catch (error) {
        console.error("Failed to fetch approved memories:", error);
      }
    };

    fetchApprovedMemories();
    const interval = setInterval(fetchApprovedMemories, 3000);
    return () => clearInterval(interval);
  }, []);

  const getCategoryForMemory = (photoUrl: string) => {
    if (photoUrl.includes("student1.jpg")) return "Classrooms";
    if (photoUrl.includes("student2.jpg")) return "Labs";
    if (photoUrl.includes("student3.jpg")) return "Sports";
    if (photoUrl.includes("placeholder.jpg")) return "Campus";
    return "School Events"; // default for custom uploads
  };

  const mappedMemories = approvedMemories.map((mem) => ({
    src: mem.image || mem.photoUrl || "",
    fallback: "/assets/images/placeholder.jpg",
    title: mem.text || mem.memoryProse || "",
    category: getCategoryForMemory(mem.image || mem.photoUrl || ""),
    real: true,
    label: "",
    isMemory: true
  }));

  const allImages = [...mappedMemories, ...images];

  const filtered = activeCategory === "All"
    ? allImages
    : allImages.filter((img) => img.category === activeCategory);

  const openLightbox = (idx: number) => setLightboxIndex(idx);
  const closeLightbox = () => setLightboxIndex(null);

  return (
    <div className="w-full">
      {/* Hero Banner */}
      <section className="bg-primary py-20 text-center text-white relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-10"
          style={{
            backgroundImage:
              "repeating-linear-gradient(45deg, transparent, transparent 20px, rgba(255,255,255,0.05) 20px, rgba(255,255,255,0.05) 40px)",
          }}
        />
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 container mx-auto px-4"
        >
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">
            Photo Gallery
          </h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            Glimpses of life, learning, and celebrations at Vijaya Bharathi School.
          </p>
        </motion.div>
      </section>

      {/* Category Filter */}
      <section className="py-8 bg-white border-b border-gray-100 sticky top-20 z-30 shadow-sm">
        <div className="container mx-auto px-4 md:px-6">
          <div className="flex flex-wrap gap-2 justify-center">
            {categories.map((cat) => (
              <button
                key={cat}
                data-testid={`filter-${cat.toLowerCase().replace(/\s/g, "-")}`}
                onClick={() => setActiveCategory(cat)}
                className={`px-5 py-2 rounded-full text-sm font-semibold transition-all border ${
                  activeCategory === cat
                    ? "bg-primary text-white border-primary shadow-md"
                    : "bg-white text-gray-600 border-gray-200 hover:border-primary hover:text-primary"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Gallery Grid */}
      <section className="py-16 bg-gray-50 min-h-screen">
        <div className="container mx-auto px-4 md:px-6">
          <motion.div
            layout
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 max-w-7xl mx-auto"
          >
            <AnimatePresence>
              {filtered.map((img, i) => (
                <motion.div
                  key={img.title}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.25, delay: i * 0.04 }}
                  whileHover={{ y: -6, scale: 1.02 }}
                  className="group cursor-pointer rounded-2xl overflow-hidden shadow-sm hover:shadow-xl transition-all"
                  onClick={() => openLightbox(filtered.indexOf(img))}
                  data-testid={`gallery-card-${i}`}
                >
                  <div className="relative aspect-[4/3] overflow-hidden">
                    {img.src && !imgErrors[allImages.indexOf(img)] ? (
                      <img
                        src={img.src}
                        alt={img.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        onError={(e) => {
                          const idx = allImages.indexOf(img);
                          if (!imgErrors[idx]) {
                            setImgErrors((prev) => ({ ...prev, [idx]: true }));
                            if (img.fallback) {
                              (e.target as HTMLImageElement).src = img.fallback;
                            }
                          }
                        }}
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${img.gradient || "from-blue-700 to-blue-900"} flex flex-col items-center justify-center`}
                      >
                        <span className="text-5xl mb-2 opacity-80">{img.icon}</span>
                        <span className="text-white/70 text-sm font-medium">{img.label}</span>
                      </div>
                    )}
                    {/* Overlay */}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                      <ZoomIn className="h-8 w-8 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lg" />
                    </div>
                    {/* Real photo badge */}
                    {img.real && (
                      <span className="absolute top-2 right-2 bg-accent text-white text-xs font-bold px-2 py-1 rounded-full shadow">
                        Live Photo
                      </span>
                    )}
                  </div>
                  <div className="bg-white px-4 py-3">
                    <p className="font-semibold text-gray-800 text-sm truncate">{img.title}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{img.category}</p>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>

          {/* Upload CTA */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mt-16 bg-white rounded-2xl border-2 border-dashed border-primary/30 p-10 text-center max-w-2xl mx-auto"
          >
            <div className="flex justify-center mb-4">
              <img src={schoolLogo} alt="Logo" className="h-14 w-14 object-contain" />
            </div>
            <h3 className="font-serif text-2xl font-bold text-primary mb-2">
              More Photos Coming Soon
            </h3>
            <p className="text-gray-500 mb-4">
              We are regularly updating our gallery with the latest events, activities, and campus life.
              Visit us or contact us to learn more about life at Vijaya Bharathi School.
            </p>
            {approvePublicGalleryPosts ? (
              <button
                onClick={() => setIsMemoryModalOpen(true)}
                className="mt-2 px-6 py-3 bg-primary hover:bg-primary/95 hover:scale-105 active:scale-100 text-white font-semibold rounded-xl shadow-lg hover:shadow-xl transition-all duration-200 flex items-center justify-center gap-2 mx-auto cursor-pointer"
              >
                <Upload className="h-5 w-5" />
                <span>Share Your Memory</span>
              </button>
            ) : (
              <div className="flex items-center justify-center gap-2 text-slate-400 font-semibold mt-2">
                <Upload className="h-5 w-5" />
                <span>Memory Sharing Disabled by Admin</span>
              </div>
            )}
          </motion.div>
        </div>
      </section>

      {/* Lightbox */}
      <AnimatePresence>
        {lightboxIndex !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
            onClick={closeLightbox}
            data-testid="lightbox-overlay"
          >
            <button
              className="absolute top-4 right-4 text-white hover:text-accent transition-colors"
              onClick={closeLightbox}
              data-testid="button-close-lightbox"
            >
              <X className="h-8 w-8" />
            </button>
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.85, opacity: 0 }}
              className="max-w-3xl w-full rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {filtered[lightboxIndex]?.src && !imgErrors[allImages.indexOf(filtered[lightboxIndex])] ? (
                <img
                  src={filtered[lightboxIndex].src!}
                  alt={filtered[lightboxIndex].title}
                  className="w-full object-contain max-h-[70vh]"
                  onError={(e) => {
                    const img = filtered[lightboxIndex];
                    const idx = allImages.indexOf(img);
                    if (!imgErrors[idx] && img.fallback) {
                      setImgErrors((prev) => ({ ...prev, [idx]: true }));
                      (e.target as HTMLImageElement).src = img.fallback;
                    }
                  }}
                />
              ) : (
                <div
                  className={`w-full aspect-video bg-gradient-to-br ${filtered[lightboxIndex]?.gradient || "from-blue-700 to-blue-900"} flex flex-col items-center justify-center`}
                >
                  <span className="text-8xl mb-4">{filtered[lightboxIndex]?.icon}</span>
                  <span className="text-white/70 text-lg font-medium">
                    {filtered[lightboxIndex]?.label}
                  </span>
                </div>
              )}
              <div className="bg-white px-6 py-4">
                <p className="font-serif font-bold text-lg text-gray-800">
                  {filtered[lightboxIndex]?.title}
                </p>
                <p className="text-sm text-gray-400">{filtered[lightboxIndex]?.category}</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Memory Submission Form Overlay */}
      <MemorySubmissionModal
        isOpen={isMemoryModalOpen}
        onClose={() => setIsMemoryModalOpen(false)}
      />
    </div>
  );
}
