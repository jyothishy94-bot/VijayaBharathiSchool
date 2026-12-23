import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import schoolLogo from "@assets/VBHS_IX-_D_2025-26_20260520_111509_1779255931201.jpg";

export function Navbar() {
  const [location] = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { label: "Home", path: "/" },
    { label: "About", path: "/about" },
    { label: "Management", path: "/management" },
    { label: "Academics", path: "/academics" },
    { label: "Facilities", path: "/facilities" },
    { label: "Activities", path: "/activities" },
    { label: "Gallery", path: "/gallery" },
    { label: "Admissions", path: "/admissions" },
    { label: "Transport", path: "/transport" },
    { label: "Contact", path: "/contact" },
  ];

  return (
    <header className="sticky top-0 z-50 w-full bg-white shadow-sm">
      {/* Row 1: Top Brand Bar */}
      <div className="border-b border-gray-100">
        <div className="container mx-auto px-4 md:px-6">
          <div className="flex h-16 sm:h-20 items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0">
              <img
                src={schoolLogo}
                alt="Vijaya Bharathi School Logo"
                className="h-11 w-11 sm:h-12 sm:w-12 object-contain rounded shrink-0"
                data-testid="img-navbar-logo"
              />
              <div className="flex flex-col min-w-0">
                <span className="font-serif font-bold text-base sm:text-xl md:text-2xl text-primary leading-tight whitespace-nowrap">
                  Vijaya Bharathi School
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-gray-500 uppercase tracking-widest hidden sm:block whitespace-nowrap">
                  Madanapalle
                </span>
              </div>
            </Link>

            <div className="hidden lg:flex items-center shrink-0">
              <Link href="/admissions">
                <Button className="bg-accent hover:bg-accent/90 text-white font-semibold rounded-full px-6 whitespace-nowrap shadow-md hover:shadow-lg transition-all">
                  Admissions Open
                </Button>
              </Link>
            </div>

            <button
              className="lg:hidden p-2 text-gray-600 hover:text-primary shrink-0"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Page Navigation Bar (Desktop) */}
      <div className="hidden lg:block bg-gray-50/70 border-b border-gray-100">
        <div className="container mx-auto px-4 md:px-6">
          <nav
            className="flex items-center justify-between xl:justify-center gap-1 xl:gap-2 py-2"
            aria-label="Primary navigation"
          >
            {navLinks.map((link) => (
              <Link
                key={link.path}
                href={link.path}
                className={`px-3 xl:px-4 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors hover:text-primary hover:bg-primary/5 ${
                  location === link.path
                    ? "text-primary bg-primary/10 font-semibold"
                    : "text-gray-600"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-b border-gray-100 bg-white">
          <div className="container mx-auto px-4 py-4 flex flex-col space-y-2">
            {navLinks.map((link) => (
              <Link
                key={link.path}
                href={link.path}
                onClick={() => setMobileMenuOpen(false)}
                className={`block px-4 py-3 rounded-md text-base font-medium ${
                  location === link.path
                    ? "bg-primary/5 text-primary font-semibold"
                    : "text-gray-700 hover:bg-gray-50 hover:text-primary"
                }`}
              >
                {link.label}
              </Link>
            ))}
            <div className="pt-4 pb-2">
              <Link href="/admissions" onClick={() => setMobileMenuOpen(false)}>
                <Button className="w-full bg-accent hover:bg-accent/90 text-white font-semibold shadow-md">
                  Admissions Open
                </Button>
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}