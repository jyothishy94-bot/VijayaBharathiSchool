import React from "react";
import { motion } from "framer-motion";
import { Link } from "wouter";
import { FileText, Phone, CheckCircle, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Admissions() {
  const steps = [
    { num: "01", title: "Enquiry", desc: "Contact our admissions office via phone, email, or by visiting the campus to inquire about available seats." },
    { num: "02", title: "Campus Visit", desc: "Schedule a campus tour to see our facilities, meet the principal, and understand our teaching methodology." },
    { num: "03", title: "Submit Documents", desc: "Submit the completed application form along with the required supporting documents listed below." },
    { num: "04", title: "Confirm Admission", desc: "Complete the fee payment process to secure and confirm the admission for the academic year." }
  ];

  return (
    <div className="w-full">
      {/* Hero Banner */}
      <section className="bg-gradient-to-r from-accent to-orange-400 py-20 text-center text-white relative overflow-hidden">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 container mx-auto px-4"
        >
          <div className="inline-block bg-white/20 px-4 py-1.5 rounded-full text-sm font-bold uppercase tracking-wider mb-6 border border-white/30 backdrop-blur-sm">
            Academic Year 2025-26
          </div>
          <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl font-bold mb-4">Admissions Open</h1>
          <p className="text-xl text-white/90 max-w-2xl mx-auto mb-8">
            Nursery to Class 10 (SSC Board). Secure your child's future at Madanapalle's trusted institution.
          </p>
          <a href="#apply">
            <Button size="lg" className="bg-primary hover:bg-primary/90 text-white rounded-full px-8 py-6 text-lg shadow-xl border border-primary-foreground/10">
              Apply Now
            </Button>
          </a>
        </motion.div>
      </section>

      <section className="py-24 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-5xl mx-auto">
            
            <div className="text-center mb-16">
              <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-4">Admission Process</h2>
              <p className="text-gray-600 text-lg">A simple and transparent process to join the Vijaya Bharathi family.</p>
            </div>

            <div className="grid md:grid-cols-4 gap-6 mb-24">
              {steps.map((step, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1 }}
                  className="bg-gray-50 p-6 rounded-2xl border border-gray-100 relative pt-12"
                >
                  <div className="absolute -top-6 left-6 h-12 w-12 rounded-full bg-primary text-white flex items-center justify-center font-bold text-xl shadow-lg border-4 border-white">
                    {step.num}
                  </div>
                  <h3 className="font-bold text-xl mb-3 text-gray-900">{step.title}</h3>
                  <p className="text-gray-600 text-sm leading-relaxed">{step.desc}</p>
                </motion.div>
              ))}
            </div>

            <div className="grid md:grid-cols-2 gap-12">
              <motion.div
                initial={{ opacity: 0, x: -30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                className="bg-blue-50 p-8 rounded-3xl border border-blue-100"
              >
                <div className="flex items-center gap-3 mb-6">
                  <FileText className="h-8 w-8 text-primary" />
                  <h3 className="font-serif text-2xl font-bold text-primary">Required Documents</h3>
                </div>
                <ul className="space-y-4">
                  {[
                    "Birth Certificate (Copy)",
                    "Aadhar Card of Student (Copy)",
                    "Aadhar Card of Parents (Copy)",
                    "Previous School Record / Transfer Certificate (if applicable)",
                    "Passport size photographs (4 copies)",
                    "Caste Certificate (if applicable)"
                  ].map((doc, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <CheckCircle className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                      <span className="text-gray-700">{doc}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>

              <motion.div
                id="apply"
                initial={{ opacity: 0, x: 30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                className="bg-orange-50 p-8 rounded-3xl border border-orange-100"
              >
                <div className="flex items-center gap-3 mb-6">
                  <Phone className="h-8 w-8 text-accent" />
                  <h3 className="font-serif text-2xl font-bold text-gray-900">Get in Touch</h3>
                </div>
                <p className="text-gray-700 mb-8 leading-relaxed">
                  Admissions are granted on a first-come, first-served basis subject to seat availability. Contact us today to secure a spot.
                </p>
                <div className="space-y-6">
                  <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <Phone className="h-6 w-6 text-accent" />
                    <div>
                      <p className="text-sm text-gray-500 font-medium">Call Admissions Office</p>
                      <p className="font-bold text-gray-900">+91 8571 223047</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                    <MapPin className="h-6 w-6 text-accent" />
                    <div>
                      <p className="text-sm text-gray-500 font-medium">Visit Campus</p>
                      <p className="font-bold text-gray-900">Vijaya Bharathi School, Madanapalle</p>
                    </div>
                  </div>
                  <Link href="/contact">
                    <Button className="w-full bg-accent hover:bg-accent/90 text-white font-bold py-6 text-lg rounded-xl shadow-md mt-4">
                      Contact Us Form
                    </Button>
                  </Link>
                </div>
              </motion.div>
            </div>

          </div>
        </div>
      </section>
    </div>
  );
}