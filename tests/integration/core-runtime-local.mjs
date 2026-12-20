import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { chromium } from "@playwright/test";
import { buildIsolatedChildEnv } from "./sec05-storage-cleanup.mjs";

// Offline only. ZAP receives public documents from a fresh logged-out context.
export async function checkRuntime(origin, requestLocal) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const pages = ["/login", "/signup", "/forgot-password"];
  const dir = mkdtempSync(".next/passive-");
  const har = dir + "/public.har";
  const browser = await chromium.launch({
    env: buildIsolatedChildEnv({ port: new URL(origin).port, supabaseUrl: origin, anonKey: "offline", serviceKey: "offline" }),
  });
  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      recordHar: { path: har, urlFilter: /^http:\/\/127\.0\.0\.1:\d+\/(login|signup|forgot-password)$/ },
    });
    await context.route("**/*", route => {
      const request = route.request();
      return new URL(request.url()).origin === origin && request.method() === "GET"
        ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    let errors = 0;
    const sensitive = /offline-service|service_role|access_token=|refresh_token=|Bearer eyJ/i;
    page.on("console", msg => { if (msg.type() === "error" || sensitive.test(msg.text())) errors++; });
    page.on("pageerror", () => errors++);
    for (const path of pages) {
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 200, path);
      const headers = response.headers();
      assert.equal(headers["x-powered-by"], undefined);
      assert.equal(headers["x-content-type-options"], "nosniff");
      assert.equal(headers["x-frame-options"], "DENY");
      assert.equal(headers["referrer-policy"], "no-referrer");
      assert.equal(headers["permissions-policy"], "camera=(self), microphone=(), geolocation=()");
      const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
      assert.ok(!sensitive.test(storage) && !/auth-token|refresh_token|access_token/i.test(storage));
      assert.ok(!sensitive.test(await response.text()));
    }
    assert.equal(errors, 0, "Unexpected browser console or page errors");
    assert.ok(!(await context.cookies()).some(c => /auth-token|recovery/i.test(c.name)));
    await context.close();
  } finally {
    await browser.close();
  }
  const data = JSON.parse(readFileSync(har, "utf8"));
  const entries = data.log.entries.filter(e => e.request.method === "GET" &&
    pages.some(path => e.request.url === origin + path) && e.response.content.mimeType.startsWith("text/html"));
  assert.equal(new Set(entries.map(e => e.request.url)).size, pages.length);
  for (const entry of entries) {
    for (const message of [entry.request, entry.response]) {
      message.cookies = [];
      message.headers = message.headers.filter(h => !/cookie|authorization/i.test(h.name));
    }
  }
  writeFileSync(har, JSON.stringify({log:{...data.log, entries}}));
  console.log("Verified public headers, console and browser storage. Passive archive:", har);
  const redirect = await requestLocal(origin + "/app", { redirect: "manual" });
  assert.equal(redirect.status, 307);
  assert.equal(new URL(redirect.headers.get("location"), origin).pathname, "/login");
  for (const action of ["upload", "remove", "signed-url"]) {
    const response = await fetch(origin + "/api/storage/" + action, { method: "POST", body: "invalid" });
    assert.equal(response.status, 401, action);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal((await response.json()).success, false);
  }
  // Loopback disables the worker. Exercise the real fetch listener with a synthetic HTTPS origin.
  const events = {};
  const site = "https://offline.invalid";
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: {location: {origin:site}, addEventListener: (key, fn) => { events[key] = fn; }},
    URL, caches: {match: async () => true},
  });
  for (const [path, headers, intercepted] of [
    ["/_next/static/client.js", {}, true], ["/api/storage/image.png", {}, false],
    ["/auth/callback", {}, false], ["/app/owner", {accept:"text/html"}, false],
    ["/app/member.js", {rsc:"1"}, false], ["https://storage.invalid/avatar.png", {}, false],
  ]) {
    let handled = false;
    events.fetch({request: new Request(new URL(path, site), {headers}), respondWith() { handled = true; }});
    assert.equal(handled, intercepted, path);
  }
  console.log("Verified protected redirect, 3 anonymous Storage denials and 6 worker cases.");
}
