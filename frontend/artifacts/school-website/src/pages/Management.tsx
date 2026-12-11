import React from "react";
import { motion } from "framer-motion";

export default function Management() {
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
          <h1 className="font-serif text-4xl md:text-5xl font-bold mb-4">Leadership</h1>
          <p className="text-xl text-primary-foreground/80 max-w-2xl mx-auto">
            Meet the dedicated minds steering Vijaya Bharathi School towards excellence.
          </p>
        </motion.div>
      </section>

      <section className="py-20 bg-gray-50">
        <div className="container mx-auto px-4 md:px-6">
          <div className="max-w-5xl mx-auto space-y-16">
            
            {/* Chairman's Message */}
            <motion.div 
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-white rounded-3xl p-8 md:p-12 shadow-sm border border-gray-100 flex flex-col md:flex-row gap-10 items-center md:items-start"
            >
              <div className="shrink-0 flex flex-col items-center">
                <div className="h-40 w-40 rounded-full bg-primary flex items-center justify-center text-white text-5xl font-serif font-bold shadow-lg">
                  NS
                </div>
                <div className="text-center mt-6">
                  <h3 className="text-2xl font-bold text-gray-900">N. Sethu</h3>
                  <p className="text-primary font-medium">Chairman</p>
                </div>
              </div>
              
              <div className="flex-grow">
                <h2 className="font-serif text-3xl font-bold text-primary mb-6">Chairman's Message</h2>
                <div className="prose prose-lg text-gray-600">
                  <p className="italic border-l-4 border-accent pl-6 mb-6 text-gray-700 bg-gray-50 p-4 rounded-r-lg">
                    "Education is the most powerful tool we can use to shape the future. Our commitment is to provide an environment where this tool is accessible, sharp, and effective."
                  </p>
                  <p>
                    It gives me immense pleasure to welcome you to Vijaya Bharathi School. When we established this institution, our primary goal was to bring high-quality, English-medium education to the children of Madanapalle at an affordable cost.
                  </p>
                  <p>
                    Over the years, we have built a legacy based on strong principles of discipline, academic rigor, and moral values. We understand the sacrifices parents make for their children's education, and we view our role as a sacred responsibility. Our dedicated teaching staff works tirelessly to ensure that every student who walks through our gates is prepared to face the challenges of tomorrow with confidence.
                  </p>
                  <p>
                    I invite you to experience the Vijaya Bharathi difference and join our growing family.
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Principal's Message */}
            <motion.div 
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-white rounded-3xl p-8 md:p-12 shadow-sm border border-gray-100 flex flex-col md:flex-row-reverse gap-10 items-center md:items-start"
            >
              <div className="shrink-0 flex flex-col items-center">
                <div className="h-40 w-40 rounded-full bg-accent flex items-center justify-center text-white text-5xl font-serif font-bold shadow-lg">
                  N
                </div>
                <div className="text-center mt-6">
                  <h3 className="text-2xl font-bold text-gray-900">Nishchitha</h3>
                  <p className="text-accent font-medium">Principal</p>
                </div>
              </div>
              
              <div className="flex-grow">
                <h2 className="font-serif text-3xl font-bold text-primary mb-6">Principal's Message</h2>
                <div className="prose prose-lg text-gray-600">
                  <p className="italic border-l-4 border-primary pl-6 mb-6 text-gray-700 bg-gray-50 p-4 rounded-r-lg">
                    "A school is not just a building with classrooms; it is a nurturing ground for potential, character, and dreams."
                  </p>
                  <p>
                    Welcome to Vijaya Bharathi School. As Principal, my focus is on ensuring that our campus remains a vibrant center of learning where discipline and academic excellence go hand in hand.
                  </p>
                  <p>
                    Our curriculum is designed to challenge students intellectually while our structured environment teaches them the importance of routine, respect, and responsibility. We take immense pride in our strong SSC Board results, but we take equal pride in seeing our students grow into well-mannered, capable individuals.
                  </p>
                  <p>
                    Our teachers are facilitators of learning who employ modern methodologies alongside traditional values. We encourage parents to be active partners in their child's educational journey, as we believe that student success is a collaborative effort between the school and the home.
                  </p>
                </div>
              </div>
            </motion.div>

          </div>
        </div>
      </section>
    </div>
  );
}