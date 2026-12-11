import React from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowRight, BookOpen, GraduationCap, Users, Trophy, ChevronRight, ShieldCheck, Heart } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="w-full">
      {/* Hero Section */}
      <section className="relative bg-primary text-white overflow-hidden">
        {/* Abstract Pattern Overlay */}
        <div className="absolute inset-0 opacity-10">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M0 40L40 0H20L0 20M40 40V20L20 40" fill="none" stroke="currentColor" strokeWidth="1"/>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)"/>
          </svg>
        </div>
        
        <div className="container mx-auto px-4 md:px-6 py-24 md:py-32 lg:py-40 relative z-10">
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8 }}
            className="max-w-3xl space-y-6"
          >
            <div className="inline-block rounded-full bg-white/20 px-4 py-1.5 text-sm font-medium text-white backdrop-blur-md border border-white/30">
              Madanapalle's Premier Institution
            </div>
            <h1 className="font-serif text-5xl md:text-6xl lg:text-7xl font-bold leading-tight">
              Vijaya Bharathi <span className="text-accent block mt-2">School</span>
            </h1>
            <p className="text-xl md:text-2xl text-white/90 max-w-2xl leading-relaxed">
              Shaping Future Leaders Through Quality Education, Discipline, and Excellence.
            </p>
            <div className="flex flex-wrap gap-4 pt-4">
              <Link href="/admissions">
                <Button size="lg" className="bg-accent hover:bg-accent/90 text-white rounded-full px-8 py-6 text-lg shadow-xl hover:shadow-2xl transition-all">
                  Admissions Open
                </Button>
              </Link>
              <Link href="/about">
                <Button size="lg" variant="outline" className="rounded-full px-8 py-6 text-lg border-white text-white hover:bg-white/10 transition-all bg-transparent">
                  Discover Our Vision
                </Button>
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Intro Section */}
      <section className="py-20 bg-gray-50">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-4xl mx-auto text-center space-y-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
            >
              <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-6">Welcome to Our Family</h2>
              <p className="text-lg md:text-xl text-gray-700 leading-relaxed font-medium">
                Vijaya Bharathi School is a well-established private English medium institution in Madanapalle, committed to providing quality and affordable education. We are known locally for our discipline, strong academic foundations, and preparing students for board examinations while nurturing their overall personality and character.
              </p>
              <div className="mt-10">
                <Link href="/about" className="inline-flex items-center text-primary font-bold hover:text-accent transition-colors">
                  Learn more about our heritage <ArrowRight className="ml-2 h-5 w-5" />
                </Link>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Key Stats Section */}
      <section className="py-16 bg-white border-y border-gray-100">
        <div className="container mx-auto px-4 md:px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-10">
            {[
              { icon: GraduationCap, title: "Nursery to Class 10", desc: "Comprehensive education" },
              { icon: BookOpen, title: "SSC Board", desc: "Recognized curriculum" },
              { icon: Users, title: "English Medium", desc: "Global communication" },
              { icon: Trophy, title: "Est. in Madanapalle", desc: "Trusted by generations" }
            ].map((stat, i) => (
              <motion.div 
                key={i}
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="flex flex-col items-center text-center p-6 rounded-2xl bg-gray-50 border border-gray-100 hover:shadow-lg transition-all"
              >
                <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-4">
                  <stat.icon className="h-7 w-7" />
                </div>
                <h3 className="font-bold text-lg text-gray-900 mb-1">{stat.title}</h3>
                <p className="text-sm text-gray-600">{stat.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Highlights Section */}
      <section className="py-24 bg-gray-50">
        <div className="container mx-auto px-4 md:px-6">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="font-serif text-3xl md:text-4xl font-bold text-primary mb-4">The Vijaya Bharathi Difference</h2>
            <p className="text-gray-600 text-lg">We focus on building strong foundations that prepare children not just for exams, but for life.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <motion.div 
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 hover:shadow-xl transition-shadow group"
            >
              <div className="h-16 w-16 bg-blue-50 rounded-2xl flex items-center justify-center text-primary mb-6 group-hover:bg-primary group-hover:text-white transition-colors">
                <BookOpen className="h-8 w-8" />
              </div>
              <h3 className="text-2xl font-bold text-gray-900 mb-4 font-serif">Academic Excellence</h3>
              <p className="text-gray-600 mb-6 leading-relaxed">
                Our curriculum is designed to build deep conceptual understanding. With experienced faculty and modern teaching methods, we ensure strong preparation for SSC Board examinations.
              </p>
              <Link href="/academics" className="inline-flex items-center font-semibold text-primary group-hover:text-accent transition-colors">
                Explore Academics <ChevronRight className="ml-1 h-4 w-4" />
              </Link>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 hover:shadow-xl transition-shadow group"
            >
              <div className="h-16 w-16 bg-orange-50 rounded-2xl flex items-center justify-center text-accent mb-6 group-hover:bg-accent group-hover:text-white transition-colors">
                <ShieldCheck className="h-8 w-8" />
              </div>
              <h3 className="text-2xl font-bold text-gray-900 mb-4 font-serif">Discipline & Values</h3>
              <p className="text-gray-600 mb-6 leading-relaxed">
                We believe discipline is the bridge between goals and accomplishment. Our structured environment fosters respect, punctuality, and strong moral character.
              </p>
              <Link href="/about" className="inline-flex items-center font-semibold text-accent group-hover:text-primary transition-colors">
                Our Core Values <ChevronRight className="ml-1 h-4 w-4" />
              </Link>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.3 }}
              className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 hover:shadow-xl transition-shadow group"
            >
              <div className="h-16 w-16 bg-green-50 rounded-2xl flex items-center justify-center text-green-600 mb-6 group-hover:bg-green-600 group-hover:text-white transition-colors">
                <Heart className="h-8 w-8" />
              </div>
              <h3 className="text-2xl font-bold text-gray-900 mb-4 font-serif">Holistic Development</h3>
              <p className="text-gray-600 mb-6 leading-relaxed">
                Education extends beyond the classroom. Through sports, arts, and cultural activities, we nurture creativity, physical fitness, and well-rounded personalities.
              </p>
              <Link href="/activities" className="inline-flex items-center font-semibold text-green-600 group-hover:text-primary transition-colors">
                Discover Activities <ChevronRight className="ml-1 h-4 w-4" />
              </Link>
            </motion.div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-24 relative overflow-hidden">
        <div className="absolute inset-0 bg-primary"></div>
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/stardust.png')] opacity-20"></div>
        <div className="container mx-auto px-4 md:px-6 relative z-10 text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="max-w-3xl mx-auto"
          >
            <h2 className="font-serif text-4xl md:text-5xl font-bold text-white mb-6">Join Vijaya Bharathi Family</h2>
            <p className="text-xl text-white/90 mb-10">
              Give your child the foundation they need to succeed. Enrollments are now open for the upcoming academic year.
            </p>
            <Link href="/admissions">
              <Button size="lg" className="bg-accent hover:bg-accent/90 text-white rounded-full px-10 py-7 text-xl shadow-2xl hover:shadow-accent/50 transition-all">
                Start Admission Process
              </Button>
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}