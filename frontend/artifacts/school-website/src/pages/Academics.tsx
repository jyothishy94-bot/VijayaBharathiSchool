import React, { useState } from "react";
import { motion } from "framer-motion";
import { BookOpen, Target, Lightbulb, PenTool } from "lucide-react";

export default function Academics() {
  const [activeTab, setActiveTab] = useState("primary");

  const methods = [
    { icon: BookOpen, title: "Structured Curriculum", desc: "Carefully planned syllabus aligning with SSC Board requirements." },
    { icon: Target, title: "Focus on Basics", desc: "Strong emphasis on fundamental concepts in math and languages." },
    { icon: Lightbulb, title: "Interactive Learning", desc: "Smart classrooms and practical examples to aid understanding." },
    { icon: PenTool, title: "Regular Assessment", desc: "Continuous evaluation to track progress and identify areas for improvement." }
  ];

  return (
    <div className="w-full">
      {/* Hero Banner */}
      <section className="bg-primary py-20 text-center text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')]"></div>
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 container mx-auto px-4"
        >
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">Academics</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            A comprehensive curriculum designed to foster intellectual growth from Nursery to SSC Board.
          </p>
        </motion.div>
      </section>

      {/* Curriculum Sections */}
      <section className="py-20 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-5xl mx-auto">
            <div className="flex flex-wrap justify-center gap-4 mb-12">
              <button 
                onClick={() => setActiveTab("pre-primary")}
                className={`px-6 py-3 rounded-full font-semibold transition-all ${activeTab === 'pre-primary' ? 'bg-primary text-white shadow-md' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                Pre-Primary (Nursery - UKG)
              </button>
              <button 
                onClick={() => setActiveTab("primary")}
                className={`px-6 py-3 rounded-full font-semibold transition-all ${activeTab === 'primary' ? 'bg-primary text-white shadow-md' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                Primary (Class 1 - 5)
              </button>
              <button 
                onClick={() => setActiveTab("high")}
                className={`px-6 py-3 rounded-full font-semibold transition-all ${activeTab === 'high' ? 'bg-primary text-white shadow-md' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                High School (Class 6 - 10)
              </button>
            </div>

            <div className="bg-gray-50 rounded-3xl p-8 md:p-12 border border-gray-100 min-h-[400px]">
              {activeTab === "pre-primary" && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
                  <h2 className="font-serif text-3xl font-bold text-primary">Pre-Primary Education</h2>
                  <p className="text-lg text-accent font-medium uppercase tracking-wider">Nursery, LKG, UKG</p>
                  <p className="text-gray-700 text-lg leading-relaxed">
                    Our pre-primary section provides a warm, nurturing environment where a child's first experiences with formal education are positive and joyful. We focus on play-way and activity-based learning.
                  </p>
                  <ul className="space-y-4 mt-8">
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Foundational Skills:</strong> Introduction to alphabets, numbers, colors, and shapes.</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Motor Skills:</strong> Activities designed to develop fine and gross motor skills.</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Social Development:</strong> Learning to share, cooperate, and communicate with peers.</span>
                    </li>
                  </ul>
                </motion.div>
              )}

              {activeTab === "primary" && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
                  <h2 className="font-serif text-3xl font-bold text-primary">Primary Education</h2>
                  <p className="text-lg text-accent font-medium uppercase tracking-wider">Class 1 to Class 5</p>
                  <p className="text-gray-700 text-lg leading-relaxed">
                    The primary years build upon the foundation laid in pre-primary, introducing formal subjects while maintaining an engaging learning environment. We emphasize reading, writing, and arithmetic skills.
                  </p>
                  <ul className="space-y-4 mt-8">
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Languages:</strong> English (First Language), Telugu/Hindi (Second/Third Languages).</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Core Subjects:</strong> Mathematics, Environmental Science (EVS).</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Skill Building:</strong> Computer Basics, General Knowledge, and Value Education.</span>
                    </li>
                  </ul>
                </motion.div>
              )}

              {activeTab === "high" && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
                  <h2 className="font-serif text-3xl font-bold text-primary">High School Education</h2>
                  <p className="text-lg text-accent font-medium uppercase tracking-wider">Class 6 to Class 10 (SSC Board)</p>
                  <p className="text-gray-700 text-lg leading-relaxed">
                    Our high school program is rigorous and highly structured, designed to prepare students comprehensively for the Andhra Pradesh State Board (SSC) Examinations.
                  </p>
                  <ul className="space-y-4 mt-8">
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Board Preparation:</strong> Intensive coaching, regular slip tests, and grand tests for Class 10.</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Sciences & Math:</strong> In-depth study of Physical Science, Biological Science, and Mathematics.</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-full bg-accent/20 flex items-center justify-center text-accent mt-0.5"><div className="h-2 w-2 rounded-full bg-accent"></div></div>
                      <span className="text-gray-700 text-lg"><strong>Doubt Clearing:</strong> Special study hours and remedial classes for subjects requiring extra attention.</span>
                    </li>
                  </ul>
                </motion.div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Teaching Methods */}
      <section className="py-24 bg-gray-50 border-t border-gray-100">
        <div className="container mx-auto px-4 md:px-6">
          <div className="text-center mb-16">
            <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-4">Our Approach to Teaching</h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              We combine traditional discipline with modern pedagogical methods to ensure effective learning.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8 max-w-6xl mx-auto">
            {methods.map((method, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100"
              >
                <div className="inline-flex h-14 w-14 items-center justify-center rounded-xl bg-blue-50 text-primary mb-6">
                  <method.icon className="h-7 w-7" />
                </div>
                <h3 className="font-bold text-xl mb-3 text-gray-900">{method.title}</h3>
                <p className="text-gray-600 leading-relaxed">{method.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}