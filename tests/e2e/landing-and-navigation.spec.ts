import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const SCREENSHOT_DIR =
  "C:/Users/Arc/.gemini/antigravity/brain/eafc90cf-554a-4290-bd47-a2f4bd235824/scratch/batch-01b-screenshots";

const ALL_VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "360x800", width: 360, height: 800 },
  { name: "320x568", width: 320, height: 568 },
] as const;

async function setPublicThemeStorage(
  page: Page,
  themeId: "obsidian-ember" | "titanium-chalk"
) {
  await page.evaluate((t) => {
    localStorage.setItem("gymapra_public_theme", t);
    document.documentElement.setAttribute("data-theme", t);
    document.documentElement.dataset.theme = t;
    const isDark = t === "obsidian-ember";
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
  }, themeId);
}

test.describe("Phase 1 E2E: Public Website, Dual Theme & Authentication Flows", () => {
  test("Landing renders approved copy, SEO JSON-LD, motion toggle, FAQ, Quick Migration modal, and omits fake legal routes", async ({
    page,
  }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    // Default public theme is obsidian-ember (Black and Orange)
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "obsidian-ember"
    );

    await expect(page.locator("h1")).toContainText("Run your gym.");
    await expect(page.locator("h1")).toContainText("From anywhere.");
    await expect(
      page.getByRole("link", { name: /Start free trial/i }).first()
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Log in/i }).first()).toBeVisible();

    // No broken legal placeholder routes
    await expect(page.locator('a[href="/privacy"]')).toHaveCount(0);
    await expect(page.locator('a[href="/terms"]')).toHaveCount(0);

    // JSON-LD schema present
    const jsonLdCount = await page
      .locator('script[type="application/ld+json"]')
      .count();
    expect(jsonLdCount).toBeGreaterThanOrEqual(1);

    // Visible decorative motion pause/play toggle has been removed from the landing interface
    await expect(
      page.getByRole("button", {
        name: /Pause decorative animation|Resume decorative animation/i,
      })
    ).toHaveCount(0);

    // FAQ item 0 starts open by default; clicking collapses it and clicking item 1 opens it
    const faqBtn = page.getByRole("button", {
      name: /Can you help move my existing records\?/i,
    });
    const faqSecondBtn = page.getByRole("button", {
      name: /How do I start\?/i,
    });
    await faqBtn.scrollIntoViewIfNeeded();
    await expect(faqBtn).toHaveAttribute("aria-expanded", "true");
    await faqSecondBtn.click();
    await expect(faqSecondBtn).toHaveAttribute("aria-expanded", "true");
    await expect(faqBtn).toHaveAttribute("aria-expanded", "false");

    // Quick Migration modal opens with tel + WhatsApp URL and returns focus on Escape
    const migrationBtn = page.getByRole("button", {
      name: /Get migration help/i,
    });
    await migrationBtn.scrollIntoViewIfNeeded();
    await migrationBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: /Call GymApra/i })
    ).toHaveAttribute("href", "tel:+919156413365");
    await expect(
      dialog.getByRole("link", { name: /WhatsApp GymApra/i })
    ).toHaveAttribute(
      "href",
      expect.stringContaining("https://wa.me/919156413365?text=")
    );

    // UI-ICON-02: Verify non-zero computed icon-to-text gap (~10px), 20px icons, and official WhatsAppIcon path
    const dialogIconAudit = await dialog.evaluate(() => {
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(".ga-contact-actions a.ga-btn"));
      return links.map((a) => {
        const cs = getComputedStyle(a);
        const svg = a.querySelector("svg")!;
        const span = a.querySelector("span")!;
        const svgRect = svg.getBoundingClientRect();
        const spanRect = span.getBoundingClientRect();
        return {
          label: a.textContent?.trim() || "",
          gapCss: cs.columnGap,
          measuredGapPx: Math.round((spanRect.left - svgRect.right) * 10) / 10,
          iconWidth: Math.round(svgRect.width),
          iconHeight: Math.round(svgRect.height),
          isWhatsAppBrandPath: svg.innerHTML.includes("17.472 14.382"),
          isGenericMessageSquare: svg.classList.contains("lucide-message-square"),
        };
      });
    });
    expect(dialogIconAudit).toHaveLength(2);
    for (const item of dialogIconAudit) {
      expect(item.measuredGapPx).toBeGreaterThanOrEqual(9);
      expect(item.iconWidth).toBeGreaterThanOrEqual(19);
      expect(item.iconWidth).toBeLessThanOrEqual(22);
      expect(item.iconHeight).toBeGreaterThanOrEqual(19);
      expect(item.iconHeight).toBeLessThanOrEqual(22);
      expect(item.isGenericMessageSquare).toBe(false);
    }
    expect(dialogIconAudit[1].isWhatsAppBrandPath).toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(migrationBtn).toBeFocused();
  });

  test("Landing interactive 4-tab demo operates isolated from backend (Dashboard, Members + Profile, Follow-ups, Attendance)", async ({
    page,
  }) => {
    await page.goto("/");

    const demoSection = page.locator("#demo");
    await demoSection.scrollIntoViewIfNeeded();
    await expect(demoSection.getByText("Sample data")).toBeVisible();
    await expect(demoSection.getByText("IronCore Fitness")).toBeVisible();

    const sidebar = demoSection.locator("aside.ga-demo-side");

    // Branch scoping updates KPI values on Dashboard
    await demoSection.getByLabel("Demo branch").selectOption("Baner");
    await expect(demoSection.locator(".ga-kpi strong").first()).toContainText("3");
    await demoSection.getByLabel("Demo branch").selectOption("All branches");

    // Members tab: search + Member Profile sub-tabs
    await sidebar.getByRole("button", { name: "Members" }).click();
    await demoSection.getByLabel("Search sample members").fill("Harsh");
    await expect(
      demoSection.getByRole("button", { name: /Harsh Deshmukh/i })
    ).toBeVisible();
    await demoSection.getByRole("button", { name: /Harsh Deshmukh/i }).click();
    await expect(
      demoSection.getByRole("heading", { name: "Harsh Deshmukh" })
    ).toBeVisible();
    await demoSection.getByRole("button", { name: "Payments" }).click();
    await expect(demoSection.getByText("Outstanding balance")).toBeVisible();
    await demoSection
      .locator(".ga-profile-tabs")
      .getByRole("button", { name: "Attendance" })
      .click();
    await expect(demoSection.getByText("Member visits")).toBeVisible();

    // Follow-ups tab: English/Hindi/Marathi preview + mark sample contact
    await sidebar.getByRole("button", { name: "Follow-ups" }).click();
    await demoSection.getByRole("button", { name: "Hindi" }).click();
    await expect(demoSection.locator(".ga-message")).toContainText("नमस्ते");
    await demoSection.getByRole("button", { name: "Marathi" }).click();
    await expect(demoSection.locator(".ga-message")).toContainText("नमस्कार");
    await demoSection
      .getByRole("button", { name: "Mark sample contact" })
      .click();
    await expect(demoSection.locator(".ga-message + small + button")).toBeDisabled();

    // Attendance tab: expired member blocked, eligible member checks in, then Reset demo
    await sidebar.getByRole("button", { name: "Attendance" }).click();
    await expect(
      demoSection.getByRole("button", { name: "Expired plan" })
    ).toBeDisabled();
    const checkInBtn = demoSection
      .getByRole("button", { name: "Check in", exact: true })
      .first();
    await checkInBtn.click();
    await expect(demoSection.getByText("Checked in").first()).toBeVisible();

    await demoSection.getByRole("button", { name: "Reset demo" }).first().click();
    await expect(
      demoSection.getByText("Welcome, Gym Owner.")
    ).toBeVisible();
  });

  test("Navigation across Landing, Login, Forgot Password, Signup, and Recovery Error state", async ({
    page,
  }) => {
    await page.goto("/");

    // Landing -> Login
    await page.getByRole("link", { name: /Log in/i }).first().click();
    await expect(page).toHaveURL(/.*login/);
    await expect(page.getByRole("heading", { name: /Welcome back/i })).toBeVisible();

    // Login -> Forgot Password
    await page.getByRole("link", { name: /Forgot password\?/i }).click();
    await expect(page).toHaveURL(/.*forgot-password/);
    await expect(
      page.getByRole("heading", { name: /Reset password/i })
    ).toBeVisible();

    // Back to Login
    await page.getByRole("link", { name: /Back to login/i }).click();
    await expect(page).toHaveURL(/.*login/);

    // Login -> Signup
    await page.getByRole("link", { name: /Start free trial/i }).click();
    await expect(page).toHaveURL(/.*signup/);
    await expect(
      page.getByRole("heading", { name: /Create your gym/i })
    ).toBeVisible();

    // Direct unauthenticated /reset-password shows expired/invalid recovery state cleanly
    await page.goto("/reset-password");
    await expect(page.getByRole("heading", { name: /Link expired/i })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Request new link/i })
    ).toBeVisible();
  });

  test("Shared public dual-theme toggle works across Landing and Auth without modifying authenticated gymapra_theme", async ({
    page,
  }) => {
    await page.goto("/");

    // Pre-populate an independent authenticated app theme preference
    await page.evaluate(() => {
      localStorage.setItem("gymapra_theme", "glacier-frost");
    });

    // Starts on obsidian-ember by default
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "obsidian-ember"
    );

    // Navbar icon-only toggle switches to titanium-chalk (White and Black)
    const navToggle = page.getByRole("button", { name: /Switch to light theme/i });
    await navToggle.click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "titanium-chalk"
    );

    // Persists onto /login and /signup under gymapra_public_theme, leaving gymapra_theme untouched
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "titanium-chalk"
    );
    await expect(page.locator("[data-auth-surface]")).toHaveCSS(
      "background-color",
      "rgb(244, 245, 247)"
    );
    await expect(page.locator('button[type="submit"]')).toHaveCSS(
      "background-color",
      "rgb(24, 24, 27)"
    );

    // Corner toggle on /login switches back to obsidian-ember
    await page.getByRole("button", { name: /Switch to dark theme/i }).click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "obsidian-ember"
    );
    await expect(page.locator("[data-auth-surface]")).toHaveCSS(
      "background-color",
      "rgb(14, 14, 16)"
    );
    await expect(page.locator('button[type="submit"]')).toHaveCSS(
      "background-color",
      "rgb(255, 101, 0)"
    );
    await expect(page.locator('button[type="submit"]')).toHaveCSS(
      "color",
      "rgb(9, 9, 10)"
    );

    await page.goto("/signup");
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      "obsidian-ember"
    );
    await expect(page.locator("input#email")).toHaveCSS(
      "background-color",
      "rgb(20, 20, 22)"
    );
    await expect(page.locator('label[for="email"]')).toHaveCSS(
      "color",
      "rgb(212, 212, 216)"
    );

    // Verify authenticated app theme key remained isolated
    const stored = await page.evaluate(() => ({
      publicTheme: localStorage.getItem("gymapra_public_theme"),
      appTheme: localStorage.getItem("gymapra_theme"),
    }));
    expect(stored.publicTheme).toBe("obsidian-ember");
    expect(stored.appTheme).toBe("glacier-frost");
  });

  test("Login renders password updated notice and supports keyboard-accessible password toggle", async ({
    page,
  }) => {
    await page.goto("/login?notice=password_updated");
    await expect(
      page.getByText("Password updated. Sign in with your new password.")
    ).toBeVisible();

    const emailInput = page.locator("#login-email");
    const pwInput = page.locator("#login-password");
    await expect(pwInput).toHaveAttribute("type", "password");

    await emailInput.focus();
    await expect(emailInput).toBeFocused();
    await page.keyboard.press("Tab"); // Forgot password link
    await page.keyboard.press("Tab"); // Password input
    await expect(pwInput).toBeFocused();
    await page.keyboard.press("Tab"); // Show password button
    const toggleBtn = page.getByRole("button", { name: "Show password" });
    await expect(toggleBtn).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(pwInput).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  test("Forgot password validates email, renders generic confirmation without fake link button, and handles 429 rate limits", async ({
    page,
  }) => {
    await page.goto("/forgot-password");

    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();

    await page.route("**/auth/v1/recover**", async (route) => {
      await route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          code: "over_email_send_rate_limit",
          msg: "For security purposes, rate limit reached.",
        }),
      });
    });

    await page.locator("#forgot-email").fill("owner@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByText("Too many requests. Please wait a few minutes.")
    ).toBeVisible();

    await page.unroute("**/auth/v1/recover**");
    await page.route("**/auth/v1/recover**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      });
    });

    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByRole("heading", { name: "Check your email" })
    ).toBeVisible();
    await expect(
      page.getByText(
        "If an account exists for this email address, you will receive a password reset link."
      )
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Resend in \d+s/ })).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /Open reset link/i })
    ).toHaveCount(0);
  });

  test("Callback without credentials redirects /reset-password cleanly to recovery=invalid and pkce_mismatch renders cleanly", async ({
    page,
  }) => {
    await page.goto("/auth/callback?next=/reset-password");
    await expect(page).toHaveURL(/\/reset-password\?recovery=invalid/);
    await expect(page.getByRole("heading", { name: "Link expired" })).toBeVisible();

    await page.goto("/reset-password?recovery=pkce_mismatch");
    await expect(
      page.getByRole("heading", { name: "Open link in original browser" })
    ).toBeVisible();
  });

  test("All 8 responsive viewports pass without horizontal overflow and capture Batch 01-B screenshots", async ({
    page,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const publicRoutes = [
      "/",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
    ] as const;

    for (const vp of ALL_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of publicRoutes) {
        await page.goto(route);
        await expect(page.locator("h1")).toBeVisible();

        const metrics = await page.evaluate((r) => {
          const base = {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
          if (r === "/") {
            return { ...base, isAuth: false as const };
          }
          const aside = document.querySelector("aside");
          const img = aside?.querySelector("img");
          const card = document.querySelector("main > div:nth-of-type(2)");
          const logoInAside = aside?.querySelector("a");
          const toggle = document.querySelector(
            'button[aria-label*="theme" i]'
          );
          const backLink = document.querySelector("main a");
          return {
            ...base,
            isAuth: true as const,
            asideDisplay: aside ? getComputedStyle(aside).display : "none",
            asideRect: aside ? aside.getBoundingClientRect().toJSON() : null,
            imgCurrentSrc: img?.currentSrc || img?.getAttribute("src") || "",
            logoTop: logoInAside ? logoInAside.getBoundingClientRect().top : null,
            cardWidth: card ? card.getBoundingClientRect().width : null,
            toggleRect: toggle ? toggle.getBoundingClientRect().toJSON() : null,
            backLinkRect: backLink
              ? backLink.getBoundingClientRect().toJSON()
              : null,
            submitRect:
              document
                .querySelector('button[type="submit"]')
                ?.getBoundingClientRect()
                .toJSON() || null,
          };
        }, route);

        expect(
          metrics.scrollWidth,
          `${route} at ${vp.name} horizontal overflow`
        ).toBeLessThanOrEqual(metrics.innerWidth);

        if (metrics.isAuth) {
          if (vp.width < 1024) {
            expect(metrics.asideDisplay, `${route} at ${vp.name}`).toBe("none");
            expect(metrics.imgCurrentSrc).toContain("data:image/gif");
            if (metrics.toggleRect && metrics.backLinkRect) {
              expect(metrics.backLinkRect.right).toBeLessThanOrEqual(
                metrics.toggleRect.left
              );
            }
          } else {
            expect(metrics.asideDisplay, `${route} at ${vp.name}`).toBe("block");
            expect(metrics.asideRect?.height).toBeGreaterThanOrEqual(
              vp.height - 2
            );
            expect(metrics.asideRect?.width).toBeGreaterThanOrEqual(
              vp.width * 0.46
            );
            expect(metrics.asideRect?.width).toBeLessThanOrEqual(vp.width * 0.5);
            expect(metrics.logoTop).toBeLessThan(80);
            expect(metrics.cardWidth).toBeGreaterThanOrEqual(420);
            expect(metrics.cardWidth).toBeLessThanOrEqual(484);

            if (
              route === "/signup" &&
              vp.name === "1366x768" &&
              metrics.submitRect
            ) {
              expect(metrics.submitRect.bottom).toBeLessThanOrEqual(vp.height);
            }
          }
        }
      }
    }

    // Capture visual screenshots across both public themes on desktop (1440x900) and mobile (390x844)
    for (const themeId of ["obsidian-ember", "titanium-chalk"] as const) {
      await page.goto("/");
      await setPublicThemeStorage(page, themeId);

      // Desktop 1440x900
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-hero-${themeId}-1440.png`),
      });

      await page.locator("#demo").scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-demo-${themeId}-1440.png`),
      });

      await page.locator("#pricing").scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-pricing-${themeId}-1440.png`),
      });

      await page.locator("footer").scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-footer-${themeId}-1440.png`),
      });

      await page.goto("/login");
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `login-${themeId}-1440.png`),
      });
      await page.goto("/signup");
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `signup-${themeId}-1440.png`),
      });

      // Mobile 390x844
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-hero-${themeId}-390.png`),
      });
      await page.locator("#demo").scrollIntoViewIfNeeded();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `landing-demo-${themeId}-390.png`),
      });

      await page.goto("/signup");
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `signup-${themeId}-390.png`),
      });
    }

    expect(errors).toEqual([]);
  });

  test("TEST-P1-012: Signup form requires valid inputs and blocks submission when empty", async ({
    page,
  }) => {
    await page.goto("/signup");

    const submitBtn = page.getByRole("button", { name: /Create My Gym/i });
    await submitBtn.click();

    await expect(page).toHaveURL(/.*signup/);
  });

  test("Batch 01-B.1: Live CSS/SVG animations, scroll reveals, magnetic buttons, demo sliding indicators, border beam, mobile motion, and reduced-motion verify cleanly", async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];

    // 1. Desktop no-preference context
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "no-preference",
    });
    const page = await desktopCtx.newPage();
    page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`console.error: ${msg.text()}`);
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(180);

    // Hero masked line-by-line reveal & absence of play/pause control
    await expect(page.locator(".ga-line-mask")).toHaveCount(2);
    await expect(
      page.getByRole("button", {
        name: /Pause decorative animation|Resume decorative animation/i,
      })
    ).toHaveCount(0);
    const heroLineMeta = await page.evaluate(() => {
      const l1 = getComputedStyle(document.querySelector(".ga-hero-line-1")!);
      const l2 = getComputedStyle(document.querySelector(".ga-hero-line-2")!);
      const p = getComputedStyle(document.querySelector(".ga-hero p")!);
      return {
        l1Anim: l1.animationName,
        l2Anim: l2.animationName,
        l1Dur: l1.animationDuration,
        l2Delay: l2.animationDelay,
        pAnim: p.animationName,
        pDur: p.animationDuration,
      };
    });
    expect(heroLineMeta.l1Anim).toBe("ga-text-mask-up");
    expect(heroLineMeta.l2Anim).toBe("ga-text-mask-up");
    expect(heroLineMeta.pAnim).toBe("ga-hero-enter");

    // Hero grid & orthogonal light beams visibly move across timestamps (obsidian-ember)
    const heroT0 = await page.evaluate(() => ({
      grid: getComputedStyle(document.querySelector(".ga-grid-drift")!).transform,
      trailH: getComputedStyle(document.querySelector(".ga-trail-one")!).transform,
      trailV: getComputedStyle(document.querySelector(".ga-trail-v1")!).transform,
      navHeight: document.querySelector(".ga-nav")!.getBoundingClientRect().height,
    }));
    await page.waitForTimeout(450);
    const heroT1 = await page.evaluate(() => ({
      grid: getComputedStyle(document.querySelector(".ga-grid-drift")!).transform,
      trailH: getComputedStyle(document.querySelector(".ga-trail-one")!).transform,
      trailV: getComputedStyle(document.querySelector(".ga-trail-v1")!).transform,
    }));
    expect(heroT1.grid).not.toBe(heroT0.grid);
    expect(heroT1.trailH).not.toBe(heroT0.trailH);
    expect(heroT1.trailV).not.toBe(heroT0.trailV);

    // Light theme (titanium-chalk) also animates grid & beams cleanly
    await page.getByRole("button", { name: /Switch to light theme/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "titanium-chalk");
    const lightT0 = await page.evaluate(
      () => getComputedStyle(document.querySelector(".ga-grid-drift")!).transform
    );
    await page.waitForTimeout(300);
    const lightT1 = await page.evaluate(
      () => getComputedStyle(document.querySelector(".ga-grid-drift")!).transform
    );
    expect(lightT1).not.toBe(lightT0);

    // Magnetic primary CTA shifts inner wrapper while keeping clickable hit rect stationary
    const primaryCta = page.locator(".ga-hero a.ga-btn-primary");
    const ctaBoxBefore = await primaryCta.boundingBox();
    expect(ctaBoxBefore).not.toBeNull();
    await page.mouse.move(
      ctaBoxBefore!.x + ctaBoxBefore!.width * 0.85,
      ctaBoxBefore!.y + ctaBoxBefore!.height * 0.8
    );
    await page.waitForTimeout(80);
    const ctaMotion = await primaryCta.evaluate((el) => ({
      mx: el.style.getPropertyValue("--mx"),
      my: el.style.getPropertyValue("--my"),
      rect: el.getBoundingClientRect().toJSON(),
    }));
    expect(ctaMotion.mx).not.toBe("");
    expect(ctaMotion.my).not.toBe("");
    expect(Math.abs(ctaMotion.rect.x - ctaBoxBefore!.x)).toBeLessThanOrEqual(1);

    // Trailing arrow moves rightward on hover, while leading Play icon on secondary CTA remains stationary
    const trailingArrowTransform = await primaryCta
      .locator("svg")
      .evaluate((el) => getComputedStyle(el).transform);
    expect(trailingArrowTransform).not.toBe("none");

    const secCta = page.locator(".ga-hero a.ga-btn-secondary");
    const secBox = await secCta.boundingBox();
    await page.mouse.move(secBox!.x + secBox!.width / 2, secBox!.y + secBox!.height / 2);
    await page.waitForTimeout(280);
    const leadingIconTransform = await secCta
      .locator("svg")
      .evaluate((el) => getComputedStyle(el).transform);
    expect(leadingIconTransform).toBe("none");

    // Product Demo: sliding sidebar indicator & Check in pop
    const demo = page.locator("#demo");
    await demo.scrollIntoViewIfNeeded();
    const ind0 = await demo
      .locator(".ga-side-indicator")
      .evaluate((el) => getComputedStyle(el).transform);
    await demo
      .locator("aside.ga-demo-side")
      .getByRole("button", { name: "Members" })
      .click();
    await page.waitForTimeout(380);
    const ind1 = await demo
      .locator(".ga-side-indicator")
      .evaluate((el) => getComputedStyle(el).transform);
    expect(ind1).not.toBe(ind0);

    await demo
      .locator("aside.ga-demo-side")
      .getByRole("button", { name: "Attendance" })
      .click();
    await demo.getByRole("button", { name: "Check in", exact: true }).first().click();
    await expect(demo.locator(".ga-check-pop").first()).toBeVisible();

    // Navbar morphs & scroll progress advances & Quick Migration connectors animate
    await page.locator("#migration").scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
    const migrationState = await page.evaluate(() => ({
      compact: document.querySelector(".ga-nav")?.classList.contains("ga-compact"),
      navHeight: document.querySelector(".ga-nav")!.getBoundingClientRect().height,
      progress: Number(
        document
          .querySelector<HTMLElement>(".ga-site")
          ?.style.getPropertyValue("--ga-progress") || "0"
      ),
      migIn: document.querySelector("#migration .ga-reveal")?.classList.contains("ga-in"),
      connectorTransform0: getComputedStyle(document.querySelector(".ga-connector i")!).transform,
    }));
    expect(migrationState.compact).toBe(true);
    expect(migrationState.navHeight).toBeLessThan(heroT0.navHeight);
    expect(migrationState.progress).toBeGreaterThan(0);
    expect(migrationState.migIn).toBe(true);
    await page.waitForTimeout(350);
    const connectorTransform1 = await page.evaluate(
      () => getComputedStyle(document.querySelector(".ga-connector i")!).transform
    );
    expect(connectorTransform1).not.toBe(migrationState.connectorTransform0);

    // Feature bento spotlight & perspective tilt respond to pointer movement
    await page.locator("#features").scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
    const featureCard = page.locator("#features .ga-feature").first();
    await expect(featureCard).toHaveClass(/ga-in/);
    const featBox = await featureCard.boundingBox();
    await page.mouse.move(
      featBox!.x + featBox!.width * 0.25,
      featBox!.y + featBox!.height * 0.3
    );
    await page.waitForTimeout(80);
    const featVars = await featureCard.evaluate((el) => ({
      spotX: el.style.getPropertyValue("--spot-x"),
      tiltX: el.style.getPropertyValue("--tilt-x"),
      tiltY: el.style.getPropertyValue("--tilt-y"),
    }));
    expect(featVars.spotX).not.toBe("");
    expect(featVars.tiltX).not.toBe("");
    expect(featVars.tiltY).not.toBe("");

    // Pricing Pro conic border beam actively rotates
    await page.locator("#pricing").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const beam0 = await page.evaluate(
      () => getComputedStyle(document.querySelector(".ga-price-featured")!, "::before").transform
    );
    await page.waitForTimeout(380);
    const beam1 = await page.evaluate(
      () => getComputedStyle(document.querySelector(".ga-price-featured")!, "::before").transform
    );
    expect(beam1).not.toBe(beam0);

    // FAQ chevron rotates when toggled
    await page.locator("#faq").scrollIntoViewIfNeeded();
    const faqTwo = page.getByRole("button", { name: /How do I start\?/i });
    await faqTwo.click();
    await expect(faqTwo.locator(".ga-faq-chevron")).toHaveClass(/open/);

    // Growth Services: 3 equal-height cards, 16:9 images loaded, bottom-aligned Quote CTAs, and service-specific WhatsApp links
    await page.mouse.move(8, 8);
    const servicesSec = page.locator("#services");
    await servicesSec.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1050);
    const serviceAudit = await servicesSec.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("#services .ga-service"));
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("#services .ga-service-img"));
      const ctas = Array.from(document.querySelectorAll("#services .ga-service-cta"));
      const cardHeights = cards.map((c) => c.getBoundingClientRect().height);
      const ctaBottoms = ctas.map((b) => b.getBoundingClientRect().bottom);
      const mediaRatios = Array.from(document.querySelectorAll("#services .ga-service-media")).map(
        (m) => m.getBoundingClientRect().width / m.getBoundingClientRect().height
      );
      return {
        cardCount: cards.length,
        heightSpread: Math.max(...cardHeights) - Math.min(...cardHeights),
        ctaBottomSpread: Math.max(...ctaBottoms) - Math.min(...ctaBottoms),
        imgsLoaded: imgs.every((img) => img.complete && img.naturalWidth > 0 && !img.currentSrc.includes("unsplash.com")),
        mediaRatios,
      };
    });
    expect(serviceAudit.cardCount).toBe(3);
    expect(serviceAudit.heightSpread).toBeLessThanOrEqual(1.5);
    expect(serviceAudit.ctaBottomSpread).toBeLessThanOrEqual(1.5);
    expect(serviceAudit.imgsLoaded).toBe(true);
    await expect(servicesSec.locator(".ga-bundles")).toHaveCount(0);
    await expect(servicesSec).not.toContainText("Digital Launch Pack");
    await expect(servicesSec).not.toContainText("Growth Pro Combo");
    await expect(servicesSec).not.toContainText("Complete Growth Suite");
    for (const ratio of serviceAudit.mediaRatios) {
      expect(Math.abs(ratio - 16 / 9)).toBeLessThan(0.08);
    }

    // Hover zoom & Quote your budget dialog WhatsApp URL per service
    const serviceCards = servicesSec.locator(".ga-service");
    const firstCardBox = await serviceCards.first().boundingBox();
    await page.mouse.move(firstCardBox!.x + 40, firstCardBox!.y + 40);
    await page.waitForTimeout(620);
    const zoomedTransform = await serviceCards
      .first()
      .locator(".ga-service-img")
      .evaluate((el) => getComputedStyle(el).transform);
    expect(zoomedTransform).not.toBe("none");

    for (const serviceName of [
      "Meta Ads Management",
      "Custom Gym Websites",
      "Social Media Management",
    ]) {
      const card = servicesSec.locator(".ga-service", { hasText: serviceName });
      await card.getByRole("button", { name: /Quote your budget/i }).click();
      const svcDialog = page.getByRole("dialog");
      await expect(svcDialog.locator("h2")).toHaveText(serviceName);
      await expect(svcDialog.getByRole("link", { name: /WhatsApp GymApra/i })).toHaveAttribute(
        "href",
        expect.stringContaining(
          encodeURIComponent(
            `Hi GymApra, I'm interested in ${serviceName} for my gym. I'd like to discuss my requirements and budget.`
          )
        )
      );
      await page.keyboard.press("Escape");
      await expect(svcDialog).toHaveCount(0);
    }

    await desktopCtx.close();

    // 2. Mobile no-preference context (grid, trail, mobile tab slider, mobile drawer animate)
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "no-preference",
    });
    const mPage = await mobileCtx.newPage();
    await mPage.goto("/", { waitUntil: "networkidle" });
    await mPage.waitForTimeout(150);

    const mT0 = await mPage.evaluate(() => ({
      grid: getComputedStyle(document.querySelector(".ga-grid-drift")!).transform,
      trail: getComputedStyle(document.querySelector(".ga-trail-one")!).transform,
    }));
    await mPage.waitForTimeout(420);
    const mT1 = await mPage.evaluate(() => ({
      grid: getComputedStyle(document.querySelector(".ga-grid-drift")!).transform,
      trail: getComputedStyle(document.querySelector(".ga-trail-one")!).transform,
    }));
    expect(mT1.grid).not.toBe(mT0.grid);
    expect(mT1.trail).not.toBe(mT0.trail);

    // Mobile drawer opens & closes smoothly
    await mPage.getByRole("button", { name: "Open navigation" }).click();
    await expect(mPage.locator(".ga-mobile-drawer")).toHaveClass(/open/);
    await mPage.getByRole("button", { name: "Close navigation" }).click();
    await expect(mPage.locator(".ga-mobile-drawer")).not.toHaveClass(/open/);

    // Mobile demo sliding tab indicator moves horizontally
    await mPage.locator("#demo").scrollIntoViewIfNeeded();
    const mInd0 = await mPage
      .locator(".ga-mobile-tab-indicator")
      .evaluate((el) => getComputedStyle(el).transform);
    await mPage
      .locator(".ga-demo-mobile-tabs")
      .getByRole("button", { name: "Follow-ups" })
      .click();
    await mPage.waitForTimeout(350);
    const mInd1 = await mPage
      .locator(".ga-mobile-tab-indicator")
      .evaluate((el) => getComputedStyle(el).transform);
    expect(mInd1).not.toBe(mInd0);
    await mobileCtx.close();

    // 3. Reduced-motion context disables CSS animations while keeping all content visible
    const reducedCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const rPage = await reducedCtx.newPage();
    await rPage.goto("/", { waitUntil: "networkidle" });
    const rChecks = await rPage.evaluate(() => ({
      prefersReduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      gridAnim: getComputedStyle(document.querySelector(".ga-grid-drift")!).animationName,
      pricingHiddenOpacity: getComputedStyle(
        document.querySelector("#pricing .ga-reveal")!
      ).opacity,
    }));
    expect(rChecks.prefersReduced).toBe(true);
    expect(rChecks.gridAnim).toBe("none");
    expect(rChecks.pricingHiddenOpacity).toBe("1");
    await reducedCtx.close();

    expect(consoleErrors).toEqual([]);
  });
});
