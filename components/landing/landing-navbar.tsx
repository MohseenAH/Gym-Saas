"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { PublicThemeToggle } from "@/components/auth/auth-theme-toggle";
import { NAV_LINKS } from "@/lib/landing/landing-data";
import { LandingBrand } from "@/components/landing/landing-brand";
import { useLandingChrome } from "@/components/landing/landing-chrome";

export function LandingNavbar() {
  const { scrolled, activeHash } = useLandingChrome();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <header className={`ga-nav ${scrolled ? "ga-compact" : ""}`}>
      <div className="ga-nav-inner">
        <a className="ga-brand-link" href="#top">
          <LandingBrand />
        </a>

        <nav className="ga-nav-links" aria-label="Main navigation">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={activeHash === item.href ? "location" : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="ga-nav-actions">
          <PublicThemeToggle
            placement="inline"
            className="ga-iconbtn ga-theme"
          />

          <Link className="ga-login" href="/login">
            Log in
          </Link>

          <Link href="/signup" className="ga-btn ga-btn-primary ga-nav-cta">
            <span className="ga-btn-inner">
              <span>Start free trial</span>
              <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>

          <button
            type="button"
            className="ga-iconbtn ga-menu"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls="ga-mobile-nav-drawer"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? (
              <X size={18} aria-hidden="true" />
            ) : (
              <Menu size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div className="ga-progress" aria-hidden="true" />

      <div
        className={`ga-mobile-drawer ${menuOpen ? "open" : ""}`}
        aria-hidden={!menuOpen}
      >
        <div className="ga-mobile-drawer-inner">
          <nav
            id="ga-mobile-nav-drawer"
            className="ga-mobile-menu"
            aria-label="Mobile navigation"
          >
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                tabIndex={menuOpen ? undefined : -1}
                onClick={() => setMenuOpen(false)}
              >
                <span>{item.label}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            ))}
            <Link
              href="/login"
              tabIndex={menuOpen ? undefined : -1}
              onClick={() => setMenuOpen(false)}
            >
              <span>Log in</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link
              href="/signup"
              className="ga-btn ga-btn-primary"
              tabIndex={menuOpen ? undefined : -1}
              onClick={() => setMenuOpen(false)}
            >
              <span className="ga-btn-inner">
                Start free trial <ArrowRight size={16} aria-hidden="true" />
              </span>
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
