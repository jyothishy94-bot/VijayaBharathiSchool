import React from "react";
import { motion } from "framer-motion";
import { Palette, Trophy, Calendar } from "lucide-react";

export default function Activities() {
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
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">Beyond the Classroom</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            Fostering creativity, physical fitness, and cultural awareness through co-curricular activities.
          </p>
        </motion.div>
      </section>

      <section className="py-20 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-5xl mx-auto space-y-24">
            
            {/* Co-Curricular */}
            <div className="grid md:grid-cols-2 gap-12 items-center">
              <motion.div 
                initial={{ opacity: 0, x: -30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
              >
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-50 text-accent mb-6">
                  <Palette className="h-8 w-8" />
                </div>
                <h2 className="font-serif text-3xl font-bold text-primary mb-6">Co-Curricular Arts</h2>
                <p className="text-gray-600 text-lg leading-relaxed mb-6">
                  We believe that artistic expression is crucial for cognitive development. Our co-curricular programs provide an outlet for students to discover and hone their creative talents.
                </p>
                <ul className="space-y-3">
                  {['Dance & Music Classes', 'Art & Craft Workshops', 'Yoga & Meditation', 'Debate & Elocution', 'Cultural Events'].map((item, i) => (
                    <li key={i} className="flex items-center text-gray-700 font-medium">
                      <div className="h-2 w-2 rounded-full bg-accent mr-3"></div>
                      {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                className="aspect-square bg-gray-100 rounded-3xl overflow-hidden flex items-center justify-center p-8 border border-gray-200"
              >
                <div className="text-center text-gray-400">
                  <Palette className="h-24 w-24 mx-auto mb-4 opacity-20" />
                  <p className="font-medium">Arts & Culture</p>
                </div>
              </motion.div>
            </div>

            {/* Sports */}
            <div className="grid md:grid-cols-2 gap-12 items-center flex-col-reverse md:flex-row-reverse">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                className="aspect-square bg-gray-100 rounded-3xl overflow-hidden flex items-center justify-center p-8 border border-gray-200"
              >
                <div className="text-center text-gray-400">
                  <Trophy className="h-24 w-24 mx-auto mb-4 opacity-20" />
                  <p className="font-medium">Sports & Athletics</p>
                </div>
              </motion.div>
              <motion.div 
                initial={{ opacity: 0, x: 30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
              >
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-primary mb-6">
                  <Trophy className="h-8 w-8" />
                </div>
                <h2 className="font-serif text-3xl font-bold text-primary mb-6">Sports & Athletics</h2>
                <p className="text-gray-600 text-lg leading-relaxed mb-6">
                  Physical education is an integral part of our curriculum. Sports teach teamwork, resilience, and leadership while ensuring students remain physically active and healthy.
                </p>
                <ul className="space-y-3">
                  {['Cricket & Volleyball', 'Athletics & Track Events', 'Indoor Games (Chess, Carrom)', 'Annual Sports Meet', 'Inter-House Competitions'].map((item, i) => (
                    <li key={i} className="flex items-center text-gray-700 font-medium">
                      <div className="h-2 w-2 rounded-full bg-primary mr-3"></div>
                      {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
            </div>

            {/* Annual Events */}
            <div className="grid md:grid-cols-2 gap-12 items-center">
              <motion.div 
                initial={{ opacity: 0, x: -30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
              >
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-green-50 text-green-600 mb-6">
                  <Calendar className="h-8 w-8" />
                </div>
                <h2 className="font-serif text-3xl font-bold text-primary mb-6">School Celebrations</h2>
                <p className="text-gray-600 text-lg leading-relaxed mb-6">
                  Events and celebrations break the routine of academic life and provide a platform for students to perform on stage, building their confidence and public speaking skills.
                </p>
                <ul className="space-y-3">
                  {['School Annual Day', 'Independence & Republic Day', 'Teachers\' & Children\'s Day', 'Science & Arts Exhibitions', 'Festival Celebrations'].map((item, i) => (
                    <li key={i} className="flex items-center text-gray-700 font-medium">
                      <div className="h-2 w-2 rounded-full bg-green-600 mr-3"></div>
                      {item}
                    </li>
                  ))}
                </ul>
              </motion.div>
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                className="aspect-square bg-gray-100 rounded-3xl overflow-hidden flex items-center justify-center p-8 border border-gray-200"
              >
                <div className="text-center text-gray-400">
                  <Calendar className="h-24 w-24 mx-auto mb-4 opacity-20" />
                  <p className="font-medium">Events & Celebrations</p>
                </div>
              </motion.div>
            </div>

          </div>
        </div>
      </section>
    </div>
  );
}