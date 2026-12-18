// Serve a standalone document so no application layout, session or client bundle runs.
export function comingSoonPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#050505">
  <title>GymApra — Coming soon</title>
  <meta name="description" content="A smarter way to run your gym. GymApra is coming soon.">
  <link rel="icon" href="/favicon.ico">
  <link rel="stylesheet" href="/coming-soon.css">
</head>
<body>
  <div class="backdrop" aria-hidden="true">
    <svg viewBox="0 0 1440 420" preserveAspectRatio="none" fill="none" stroke="currentColor">
      ${Array.from({ length: 32 }, (_, i) => `
      <path d="M -40 ${100 + 10 * i}
        C 175 ${-95 + i * 17}, 270 ${350 - i * 5}, 690 ${315 + i * 5}
        S 1210 ${-35 + i * 17}, 1480 ${80 + i * 7}"/>`).join("")}
    </svg>
  </div>
  <main>
    <div class="logo" role="img" aria-label="GymApra — Gym Management Platform">
      <img class="symbol" src="/brand/coming-soon-brand.webp" alt="" width="518" height="429">
      <img class="wordmark" src="/brand/coming-soon-word-dark.webp" alt="" width="830" height="97">
      <img src="/brand/coming-soon-tag-dark.webp" alt="" width="902" height="29">
    </div>
    <p class="status">Currently in development</p>
    <h1>The future of <span>gym management.</span></h1>
    <div class="rotation">
      <span>Coming soon.</span>
      <span aria-hidden="true">Built for gym owners.</span>
      <span aria-hidden="true">Simplify your operations.</span>
      <span aria-hidden="true">Power your growth.</span>
    </div>
    <p class="description">We're building a smarter way to run your gym. Less paperwork, better operations and more time to grow your business.</p>
    <div class="line" aria-hidden="true"></div>
  </main>
  <footer>© ${new Date().getUTCFullYear()} GymApra. All rights reserved.</footer>
</body>
</html>`;
}
