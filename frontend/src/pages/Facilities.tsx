import React from "react";
import { motion } from "framer-motion";
import { Monitor, FlaskConical, Laptop, Library, Tent, Camera, Droplets, Bus } from "lucide-react";

export default function Facilities() {
  const facilities = [
    { icon: Monitor, title: "Smart Classrooms", desc: "Digital boards and visual aids to make learning interactive and engaging." },
    { icon: FlaskConical, title: "Science Laboratory", desc: "Well-equipped lab for practical experiments in Physics, Chemistry, and Biology." },
    { icon: Laptop, title: "Computer Laboratory", desc: "Modern computer lab to impart essential digital skills from an early age." },
    { icon: Library, title: "School Library", desc: "A quiet space stocked with academic books, reference materials, and storybooks." },
    { icon: Tent, title: "Playground", desc: "Ample outdoor space for physical education, sports, and recreational activities." },
    { icon: Camera, title: "CCTV Security", desc: "24/7 camera surveillance across the campus to ensure student safety." },
    { icon: Droplets, title: "Safe Drinking Water", desc: "RO purified drinking water facilities available on all floors." },
    { icon: Bus, title: "School Transport", desc: "Dedicated bus fleet covering major routes in and around Madanapalle." }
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
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">Campus Facilities</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            A safe, equipped, and conducive environment designed to support holistic learning.
          </p>
        </motion.div>
      </section>

      {/* Facilities Grid */}
      <section className="py-20 bg-gray-50">
        <div className="container mx-auto px-4 md:px-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl mx-auto">
            {facilities.map((facility, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, scale: 0.95 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: i * 0.05 }}
                className="bg-white p-8 rounded-2xl border border-gray-200 hover:border-primary/30 hover:shadow-lg transition-all group"
              >
                <div className="h-16 w-16 bg-gray-50 rounded-full flex items-center justify-center text-primary mb-6 group-hover:bg-primary group-hover:text-white transition-colors">
                  <facility.icon className="h-8 w-8" />
                </div>
                <h3 className="font-bold text-xl mb-3 text-gray-900">{facility.title}</h3>
                <p className="text-gray-600 leading-relaxed">{facility.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}