import React from "react";
import { motion } from "framer-motion";
import { BookOpen, ShieldCheck, Heart, GraduationCap } from "lucide-react";

export default function About() {
  const values = [
    { icon: BookOpen, title: "Academic Excellence", desc: "Rigorous curriculum focused on strong foundations and board exam preparation." },
    { icon: ShieldCheck, title: "Discipline", desc: "A structured environment that instills respect, punctuality, and moral values." },
    { icon: Heart, title: "Holistic Growth", desc: "Nurturing physical, emotional, and social development alongside academics." },
    { icon: GraduationCap, title: "Affordable Quality", desc: "Making premium English-medium education accessible to all sections of society." }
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
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">About Us</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            Discover the legacy, values, and vision that make Vijaya Bharathi School a trusted name in education.
          </p>
        </motion.div>
      </section>

      {/* About the School */}
      <section className="py-20 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-4xl mx-auto">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-6">Our Story</h2>
              <div className="prose prose-lg text-gray-600 max-w-none">
                <p>
                  Established with a profound commitment to educational excellence, Vijaya Bharathi School has grown to become one of Madanapalle's most respected private English medium institutions. From our humble beginnings to our current stature, our journey has been guided by a single unwavering principle: providing quality education that shapes character and builds futures.
                </p>
                <p>
                  We believe that education is not merely about academic instruction, but about kindling curiosity, instilling discipline, and nurturing values. Our campus provides a safe, structured, and stimulating environment where students from Nursery to Class 10 (SSC Board) can discover their potential.
                </p>
                <p>
                  At Vijaya Bharathi, we recognize that parents place immense trust in us when they enroll their children. We honor this trust by maintaining high academic standards, employing dedicated educators, and ensuring that our fees remain affordable without compromising on quality.
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Vision & Mission */}
      <section className="py-20 bg-gray-50 border-y border-gray-100">
        <div className="container mx-auto px-4 md:px-6">
          <div className="grid md:grid-cols-2 gap-12 max-w-5xl mx-auto">
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100"
            >
              <h2 className="font-serif text-3xl font-bold text-primary mb-4">Our Vision</h2>
              <p className="text-gray-600 text-lg leading-relaxed">
                To be a premier educational institution that cultivates lifelong learners, principled citizens, and future leaders by providing an environment where knowledge, discipline, and excellence converge.
              </p>
            </motion.div>
            
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100"
            >
              <h2 className="font-serif text-3xl font-bold text-accent mb-4">Our Mission</h2>
              <p className="text-gray-600 text-lg leading-relaxed">
                To deliver comprehensive English medium education that bridges strong academic fundamentals with character development, preparing students to excel in board examinations and in life.
              </p>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Core Values */}
      <section className="py-24 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="text-center mb-16">
            <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-4">Our Core Values</h2>
            <p className="text-gray-600 text-lg max-w-2xl mx-auto">
              The guiding principles that shape our educational philosophy and daily practices.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8 max-w-6xl mx-auto">
            {values.map((value, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="text-center p-8 rounded-2xl bg-gray-50 hover:bg-white hover:shadow-xl transition-all border border-transparent hover:border-gray-100"
              >
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary mb-6">
                  <value.icon className="h-8 w-8" />
                </div>
                <h3 className="font-bold text-xl mb-3 text-gray-900">{value.title}</h3>
                <p className="text-gray-600 leading-relaxed">{value.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}