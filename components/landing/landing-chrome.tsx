"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { Check, Phone, X } from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import "./gymapra-landing.css";
import {
  COMPANY_CONTACT,
  PUBLIC_CONTACT_NOTICE,
  buildSupportWhatsAppUrl,
} from "@/lib/config/company";
import { NAV_LINKS, type DemoTab } from "@/lib/landing/landing-data";

interface LandingChromeContextValue {
  scrolled: boolean;
  activeHash: string;
  prefersReduced: boolean;
  openContact: (topic: string, whatsappMessage?: string) => void;
  showToast: (message: string) => void;
  jumpToDemoTab: (tab: DemoTab) => void;
}

const LandingChromeContext = createContext<LandingChromeContextValue | null>(
  null
);

export function useLandingChrome(): LandingChromeContextValue {
  const ctx = useContext(LandingChromeContext);
  if (!ctx) {
    throw new Error("useLandingChrome must be used inside LandingChrome");
  }
  return ctx;
}

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined" || !("matchMedia" in window)) {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || !("matchMedia" in window)) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function LandingChrome({ children }: { children: React.ReactNode }) {
  const prefersReduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );

  const [scrolled, setScrolled] = useState(false);
  const [activeHash, setActiveHash] = useState("");
  const [toast, setToast] = useState("");
  const [contactState, setContactState] = useState<{
    topic: string;
    whatsappMessage?: string;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = setTimeout(() => setToast(""), 3200);
  }, []);

  const openContact = useCallback(
    (topic: string, whatsappMessage?: string) => {
      if (typeof document !== "undefined") {
        lastTriggerRef.current = document.activeElement as HTMLElement | null;
      }
      setContactState({ topic, whatsappMessage });
    },
    []
  );

  const closeContact = useCallback(() => {
    setContactState(null);
    requestAnimationFrame(() => {
      lastTriggerRef.current?.focus?.();
    });
  }, []);

  const jumpToDemoTab = useCallback((tab: DemoTab) => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent<DemoTab>("gymapra-demo-tab", { detail: tab })
      );
    }
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const reveals = Array.from(root.querySelectorAll<HTMLElement>(".ga-reveal"));
    let revealObserver: IntersectionObserver | undefined;
    let navObserver: IntersectionObserver | undefined;
    let heroObserver: IntersectionObserver | undefined;

    const revealElement = (el: HTMLElement) => {
      if (el.classList.contains("ga-in")) return;
      el.classList.add("ga-in");
      el.removeAttribute("data-reveal-pending");
      revealObserver?.unobserve(el);
    };

    const handleVisibility = () => {
      root.classList.toggle("ga-hidden", document.hidden);
    };

    if (!prefersReduced && "IntersectionObserver" in window) {
      // Single IntersectionObserver for all .ga-reveal elements (zero scroll polling / getBoundingClientRect loops).
      // Use threshold 0.01 + rootMargin so tall mobile blocks (360px–390px) always trigger reliably.
      for (const node of reveals) {
        node.setAttribute("data-reveal-pending", "true");
      }

      revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              revealElement(entry.target as HTMLElement);
            }
          }
        },
        { threshold: 0.01, rootMargin: "0px 0px -4% 0px" }
      );
      for (const node of reveals) {
        revealObserver.observe(node);
      }
    } else {
      for (const node of reveals) {
        revealElement(node);
      }
    }

    if ("IntersectionObserver" in window) {
      // Observe hero section to toggle compact navbar & pause hero animations offscreen (zero scroll listener).
      const heroEl = document.getElementById("top");
      if (heroEl) {
        heroObserver = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            const isHeroAway = !entry.isIntersecting;
            root.classList.toggle("ga-hero-away", isHeroAway);
            setScrolled((prev) => (prev === isHeroAway ? prev : isHeroAway));
          },
          { threshold: 0 }
        );
        heroObserver.observe(heroEl);
      }

      // Observe nav target sections for activeHash without getBoundingClientRect() scroll loops.
      const navSections = NAV_LINKS.map((item) => ({
        href: item.href,
        el: document.querySelector<HTMLElement>(item.href),
      })).filter(
        (entry): entry is { href: (typeof NAV_LINKS)[number]["href"]; el: HTMLElement } =>
          Boolean(entry.el)
      );

      if (navSections.length > 0) {
        const visibleSet = new Set<string>();
        navObserver = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const match = navSections.find((s) => s.el === entry.target);
              if (!match) continue;
              if (entry.isIntersecting) visibleSet.add(match.href);
              else visibleSet.delete(match.href);
            }
            let nextActive = "";
            for (const s of navSections) {
              if (visibleSet.has(s.href)) {
                nextActive = s.href;
                break;
              }
            }
            setActiveHash((prev) => (prev === nextActive ? prev : nextActive));
          },
          { rootMargin: "-20% 0px -65% 0px", threshold: 0 }
        );
        for (const s of navSections) {
          navObserver.observe(s.el);
        }
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      document.removeEventListener("visibilitychange", handleVisibility);
      revealObserver?.disconnect();
      navObserver?.disconnect();
      heroObserver?.disconnect();
    };
  }, [prefersReduced]);

  useEffect(() => {
    if (!contactState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeContact();
        return;
      }
      if (e.key === "Tab") {
        const items = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>(
            ".ga-dialog button:not(:disabled), .ga-dialog a[href]"
          ) || []
        );
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [contactState, closeContact]);

  const contextValue = useMemo<LandingChromeContextValue>(
    () => ({
      scrolled,
      activeHash,
      prefersReduced,
      openContact,
      showToast,
      jumpToDemoTab,
    }),
    [scrolled, activeHash, prefersReduced, openContact, showToast, jumpToDemoTab]
  );

  return (
    <LandingChromeContext.Provider value={contextValue}>
      <div
        ref={rootRef}
        className="ga-site"
      >
        <a className="ga-skip" href="#main">
          Skip to content
        </a>

        {children}

        {toast && (
          <div className="ga-toast" role="status" aria-live="polite">
            <Check size={16} aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}

        {contactState && (
          <div className="ga-dialog-backdrop" onClick={closeContact}>
            <section
              className="ga-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ga-contact-title"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="ga-iconbtn ga-dialog-close"
                aria-label="Close contact dialog"
                autoFocus
                onClick={closeContact}
              >
                <X size={18} aria-hidden="true" />
              </button>
              <span className="ga-eyebrow">PERSONAL ASSISTANCE</span>
              <h2 id="ga-contact-title">{contactState.topic}</h2>
              <p>
                Talk to our team to arrange assistance. Pune visits are subject
                to location and availability.
              </p>

              <div className="ga-contact-actions">
                <a
                  className="ga-btn ga-btn-secondary ga-btn-contact"
                  href={COMPANY_CONTACT.callUrl}
                >
                  <Phone size={20} className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Call GymApra ({COMPANY_CONTACT.phone})</span>
                </a>
                <a
                  className="ga-btn ga-btn-whatsapp ga-btn-contact"
                  href={buildSupportWhatsAppUrl(
                    contactState.topic,
                    contactState.whatsappMessage
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppIcon size={20} className="w-5 h-5 shrink-0" />
                  <span>WhatsApp GymApra</span>
                </a>
              </div>

              <small>{PUBLIC_CONTACT_NOTICE}</small>
            </section>
          </div>
        )}
      </div>
    </LandingChromeContext.Provider>
  );
}

function useMagneticHandlers<T extends HTMLElement>(disabled: boolean) {
  const rafRef = useRef(0);

  const onMouseMove = (e: React.MouseEvent<T>) => {
    if (
      disabled ||
      typeof window === "undefined" ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }
    const el = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = ((clientX - (rect.left + rect.width / 2)) / rect.width) * 6;
      const dy = ((clientY - (rect.top + rect.height / 2)) / rect.height) * 4;
      el.style.setProperty("--mx", `${dx.toFixed(1)}px`);
      el.style.setProperty("--my", `${dy.toFixed(1)}px`);
    });
  };

  const onMouseLeave = (e: React.MouseEvent<T>) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    e.currentTarget.style.setProperty("--mx", "0px");
    e.currentTarget.style.setProperty("--my", "0px");
  };

  return { onMouseMove, onMouseLeave };
}

export function MagneticActionLink({
  href,
  children,
  kind = "primary",
  className = "",
}: {
  href: string;
  children: React.ReactNode;
  kind?: "primary" | "secondary";
  className?: string;
}) {
  const { prefersReduced } = useLandingChrome();
  const isAnchor = href.startsWith("#");
  const magnetic = useMagneticHandlers<HTMLAnchorElement>(prefersReduced);

  const resolvedClass = `ga-btn ga-btn-${kind} ${className}`;
  const innerContent = <span className="ga-btn-inner">{children}</span>;

  if (isAnchor) {
    return (
      <a href={href} className={resolvedClass} {...magnetic}>
        {innerContent}
      </a>
    );
  }

  return (
    <Link href={href} className={resolvedClass} {...magnetic}>
      {innerContent}
    </Link>
  );
}

export function ContactDialogTrigger({
  topic,
  whatsappMessage,
  children,
  variant = "button",
  kind = "primary",
  className = "",
}: {
  topic: string;
  whatsappMessage?: string;
  children: React.ReactNode;
  variant?: "button" | "text" | "footer";
  kind?: "primary" | "secondary";
  className?: string;
}) {
  const { prefersReduced, openContact } = useLandingChrome();
  const isButtonVariant = variant === "button";
  const magnetic = useMagneticHandlers<HTMLButtonElement>(
    prefersReduced || !isButtonVariant
  );

  const resolvedClass =
    variant === "text"
      ? `ga-textbtn ${className}`
      : variant === "footer"
      ? className
      : `ga-btn ga-btn-${kind} ${className}`;

  return (
    <button
      type="button"
      className={resolvedClass}
      onClick={() => openContact(topic, whatsappMessage)}
      onMouseMove={isButtonVariant ? magnetic.onMouseMove : undefined}
      onMouseLeave={isButtonVariant ? magnetic.onMouseLeave : undefined}
    >
      {isButtonVariant ? <span className="ga-btn-inner">{children}</span> : children}
    </button>
  );
}

export function DemoJumpLink({
  targetTab,
  children,
}: {
  targetTab: DemoTab;
  children: React.ReactNode;
}) {
  const { jumpToDemoTab } = useLandingChrome();

  return (
    <a
      className="ga-feature-link"
      href="#demo"
      onClick={() => jumpToDemoTab(targetTab)}
    >
      {children}
    </a>
  );
}

export function SpotlightFeatureArticle({
  children,
  wide = false,
  stagger = 0,
}: {
  children: React.ReactNode;
  wide?: boolean;
  stagger?: 0 | 1 | 2 | 3;
}) {
  const { prefersReduced } = useLandingChrome();
  const rafRef = useRef(0);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (
      prefersReduced ||
      typeof window === "undefined" ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }
    const el = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const nx = (x / rect.width - 0.5) * 2;
      const ny = (y / rect.height - 0.5) * 2;
      el.style.setProperty("--spot-x", `${x.toFixed(0)}px`);
      el.style.setProperty("--spot-y", `${y.toFixed(0)}px`);
      el.style.setProperty("--tilt-x", `${(-ny * 1.4).toFixed(2)}deg`);
      el.style.setProperty("--tilt-y", `${(nx * 1.4).toFixed(2)}deg`);
    });
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    e.currentTarget.style.setProperty("--tilt-x", "0deg");
    e.currentTarget.style.setProperty("--tilt-y", "0deg");
  };

  return (
    <article
      className={`ga-feature ${wide ? "ga-wide" : ""} ga-reveal`}
      data-stagger={stagger > 0 ? stagger : undefined}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {children}
    </article>
  );
}
