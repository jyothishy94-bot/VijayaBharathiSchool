import React from "react";
import { motion } from "framer-motion";
import { Bus, MapPin, ShieldCheck, Clock } from "lucide-react";

export default function Transport() {
  const benefits = [
    { icon: MapPin, title: "Wide Coverage", desc: "Routes covering all major residential areas in and around Madanapalle town." },
    { icon: ShieldCheck, title: "Safe & Secure", desc: "Well-maintained vehicles with experienced drivers and attendants on board." },
    { icon: Clock, title: "Punctual Service", desc: "Strict adherence to timings ensuring students reach school and home on time." },
    { icon: Bus, title: "Comfortable Fleet", desc: "Dedicated school buses designed for student comfort and safety." }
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
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">School Transport</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            Safe, reliable, and convenient commute for our students across Madanapalle.
          </p>
        </motion.div>
      </section>

      <section className="py-20 bg-gray-50 min-h-screen">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-5xl mx-auto space-y-16">
            
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-white p-8 md:p-12 rounded-3xl shadow-sm border border-gray-100 text-center"
            >
              <div className="inline-flex h-20 w-20 items-center justify-center rounded-full bg-accent/10 text-accent mb-6">
                <Bus className="h-10 w-10" />
              </div>
              <h2 className="font-serif text-3xl font-bold text-gray-900 mb-6">Transport Facility</h2>
              <p className="text-lg text-gray-600 max-w-3xl mx-auto leading-relaxed">
                Vijaya Bharathi School provides a dedicated transport facility for the convenience of students. We understand that a safe commute is a priority for parents. Our transport system is managed with strict safety protocols, ensuring peace of mind for parents and a comfortable journey for children.
              </p>
            </motion.div>

            <div className="grid md:grid-cols-2 gap-6">
              {benefits.map((benefit, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1 }}
                  className="bg-white p-8 rounded-2xl border border-gray-100 flex items-start gap-6 hover:shadow-md transition-shadow"
                >
                  <div className="h-14 w-14 rounded-xl bg-blue-50 text-primary flex items-center justify-center shrink-0">
                    <benefit.icon className="h-7 w-7" />
                  </div>
                  <div>
                    <h3 className="font-bold text-xl text-gray-900 mb-2">{benefit.title}</h3>
                    <p className="text-gray-600 leading-relaxed">{benefit.desc}</p>
                  </div>
                </motion.div>
              ))}
            </div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-primary text-white p-8 md:p-10 rounded-3xl text-center"
            >
              <h3 className="font-serif text-2xl font-bold mb-4">Need Transport Route Details?</h3>
              <p className="text-primary-foreground/80 mb-8 max-w-2xl mx-auto">
                Transport fees vary based on the distance from the school. Please contact the school office to check the exact route availability and fee structure for your area.
              </p>
              <div className="inline-flex items-center gap-3 bg-white/10 px-6 py-3 rounded-full font-bold">
                <MapPin className="h-5 w-5" />
                Office: +91 8571 223047
              </div>
            </motion.div>

          </div>
        </div>
      </section>
    </div>
  );
}