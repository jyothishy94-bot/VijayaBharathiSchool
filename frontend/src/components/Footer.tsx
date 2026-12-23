import React from "react";
import { Link } from "wouter";
import { Facebook, Instagram, Youtube, MapPin, Phone, Mail, ExternalLink } from "lucide-react";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";
import { CAMPUS_LOCATION } from "@/lib/campusLocation";

export function Footer() {
  return (
    <footer className="bg-primary text-white pt-16 pb-8">
      <div className="container mx-auto px-4 md:px-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-12 mb-12">
          {/* Column 1: Brand */}
          <div className="flex flex-col space-y-4">
            <div className="flex items-center gap-3">
              <img
                src={schoolLogo}
                alt="Vijaya Bharathi School Logo"
                className="h-14 w-14 object-contain rounded bg-white p-1"
                data-testid="img-footer-logo"
              />
              <span className="font-serif font-bold text-2xl">
                Vijaya Bharathi School
              </span>
            </div>
            <p className="text-primary-foreground/80 mt-4 leading-relaxed">
              Shaping future leaders through quality education. A premier English medium institution committed to holistic development.
            </p>
            <div className="mt-4 pt-4 border-t border-white/20 inline-block">
              <p className="font-medium text-accent tracking-wider uppercase text-sm">
                Knowledge • Discipline • Excellence
              </p>
            </div>
          </div>

          {/* Column 2: Quick Links */}
          <div>
            <h3 className="text-xl font-serif font-bold mb-6">Quick Links</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-primary-foreground/80">
              <Link href="/" className="hover:text-white hover:underline transition-colors">Home</Link>
              <Link href="/about" className="hover:text-white hover:underline transition-colors">About Us</Link>
              <Link href="/management" className="hover:text-white hover:underline transition-colors">Management</Link>
              <Link href="/academics" className="hover:text-white hover:underline transition-colors">Academics</Link>
              <Link href="/facilities" className="hover:text-white hover:underline transition-colors">Facilities</Link>
              <Link href="/activities" className="hover:text-white hover:underline transition-colors">Activities</Link>
              <Link href="/gallery" className="hover:text-white hover:underline transition-colors">Gallery</Link>
              <Link href="/admissions" className="hover:text-white hover:underline transition-colors">Admissions</Link>
              <Link href="/transport" className="hover:text-white hover:underline transition-colors">Transport</Link>
              <Link href="/contact" className="hover:text-white hover:underline transition-colors">Contact</Link>
            </div>
          </div>

          {/* Column 3: Contact */}
          <div>
            <h3 className="text-xl font-serif font-bold mb-6">Contact Us</h3>
            <ul className="space-y-4 text-primary-foreground/80">
              <li className="flex items-start gap-3">
                <MapPin className="h-5 w-5 mt-1 shrink-0 text-accent" />
                <div className="space-y-1.5">
                  <span className="block">
                    {CAMPUS_LOCATION.name},<br />
                    {CAMPUS_LOCATION.address}
                  </span>
                  <a
                    href={CAMPUS_LOCATION.directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
                  >
                    <span>View on Google Maps</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </li>
              <li className="flex items-center gap-3">
                <Phone className="h-5 w-5 shrink-0 text-accent" />
                <span>+91 8571 223047</span>
              </li>
              <li className="flex items-center gap-3">
                <Mail className="h-5 w-5 shrink-0 text-accent" />
                <span>vijayabharathischool@gmail.com</span>
              </li>
            </ul>

            <div className="flex items-center gap-4 mt-8">
              <a href="#" className="h-10 w-10 rounded-full bg-white/10 flex items-center justify-center hover:bg-accent hover:text-white transition-all text-white">
                <Facebook className="h-5 w-5" />
                <span className="sr-only">Facebook</span>
              </a>
              <a href="#" className="h-10 w-10 rounded-full bg-white/10 flex items-center justify-center hover:bg-accent hover:text-white transition-all text-white">
                <Instagram className="h-5 w-5" />
                <span className="sr-only">Instagram</span>
              </a>
              <a href="#" className="h-10 w-10 rounded-full bg-white/10 flex items-center justify-center hover:bg-accent hover:text-white transition-all text-white">
                <Youtube className="h-5 w-5" />
                <span className="sr-only">YouTube</span>
              </a>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-white/20 text-center text-primary-foreground/60 text-sm">
          <p>© {new Date().getFullYear()} Vijaya Bharathi School. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}