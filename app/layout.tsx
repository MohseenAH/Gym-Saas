import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "GymApra V2 — Gym Management Platform",
  description: "Modern, high-velocity gym management and member intelligence OS",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "GymApra",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isProd = process.env.NODE_ENV === "production";

  return (
    <html lang="en" data-theme="titanium-chalk" suppressHydrationWarning>
      <body className="antialiased min-h-screen bg-background text-foreground selection:bg-primary/20 selection:text-primary" suppressHydrationWarning>
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var p = window.location.pathname || "/";
                var isPublicRoute =
                  p === "/" ||
                  p === "/login" ||
                  p === "/signup" ||
                  p === "/forgot-password" ||
                  p === "/reset-password" ||
                  p === "/onboarding" ||
                  p === "/select-workspace" ||
                  p.indexOf("/invite/") === 0 ||
                  p.indexOf("/auth/") === 0;
                var t;
                if (isPublicRoute) {
                  var pt = localStorage.getItem("gymapra_public_theme") || localStorage.getItem("gymapra-public-theme");
                  t = (pt === "titanium-chalk" || pt === "obsidian-ember") ? pt : "titanium-chalk";
                  localStorage.setItem("gymapra_public_theme", t);
                } else {
                  var validThemes = ["titanium-chalk", "ember-white", "obsidian-champagne", "obsidian-ember"];
                  t = localStorage.getItem("gymapra_theme");
                  if (t === "emerald-mist" || t === "alpine-jade" || t === "light" || t === "sage") t = "titanium-chalk";
                  else if (t === "glacier-frost" || t === "glacier-slate") t = "ember-white";
                  else if (t === "electric-sapphire" || t === "arctic-titanium") t = "obsidian-ember";
                  else if (t === "royal-bordeaux" || t === "dark" || t === "iron") t = "obsidian-champagne";
                  if (!t || validThemes.indexOf(t) === -1) {
                    t = "titanium-chalk";
                  }
                  localStorage.setItem("gymapra_theme", t);
                }
                document.documentElement.setAttribute("data-theme", t);
                document.documentElement.dataset.theme = t;
                var isDark = t === "obsidian-champagne" || t === "obsidian-ember";
                document.documentElement.classList.toggle("dark", isDark);
                document.documentElement.style.colorScheme = isDark ? "dark" : "light";
                var themeMeta = document.querySelector('meta[name="theme-color"]');
                if (themeMeta) {
                  themeMeta.setAttribute("content", isDark ? "#09090b" : "#FFFFFF");
                }
              } catch (e) {}
            `,
          }}
        />
        {children}
        <Script
          id="sw-register"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: isProd
              ? `
              if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
                var host = window.location.hostname;
                var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
                if (isLocal) {
                  navigator.serviceWorker.getRegistrations().then(function(regs) {
                    regs.forEach(function(reg) { reg.unregister(); });
                  }).catch(function() {});
                  if ('caches' in window) {
                    caches.keys().then(function(keys) {
                      keys.forEach(function(key) {
                        if (key.indexOf('gymapra') === 0) caches.delete(key);
                      });
                    }).catch(function() {});
                  }
                } else if (window.location.protocol === 'https:') {
                  window.addEventListener('load', function() {
                    navigator.serviceWorker.register('/sw.js').catch(function() {});
                  });
                }
              }
            `
              : `
              if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then(function(regs) {
                  regs.forEach(function(reg) { reg.unregister(); });
                }).catch(function() {});
                if ('caches' in window) {
                  caches.keys().then(function(keys) {
                    keys.forEach(function(key) {
                      if (key.indexOf('gymapra') === 0) caches.delete(key);
                    });
                  }).catch(function() {});
                }
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
