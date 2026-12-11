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
    <header className="sticky top-0 z-50 w-full bg-white border-b border-gray-100 shadow-sm">
      <div className="container mx-auto px-4 md:px-6">
        <div className="flex h-20 items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <img
              src={schoolLogo}
              alt="Vijaya Bharathi School Logo"
              className="h-14 w-14 object-contain rounded"
              data-testid="img-navbar-logo"
            />
            <div className="flex flex-col">
              <span className="font-serif font-bold text-xl text-primary leading-tight">
                Vijaya Bharathi School
              </span>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-widest hidden sm:block">
                Madanapalle
              </span>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-1 xl:gap-2">
            {navLinks.map((link) => (
              <Link
                key={link.path}
                href={link.path}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors hover:text-primary hover:bg-primary/5 ${
                  location === link.path
                    ? "text-primary bg-primary/5 font-semibold"
                    : "text-gray-600"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="hidden lg:flex items-center">
            <Link href="/admissions">
              <Button className="bg-accent hover:bg-accent/90 text-white font-semibold rounded-full px-6 shadow-md hover:shadow-lg transition-all">
                Admissions Open
              </Button>
            </Link>
          </div>

          <button
            className="lg:hidden p-2 text-gray-600 hover:text-primary"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-gray-100 bg-white">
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