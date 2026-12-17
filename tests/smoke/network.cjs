// Only loaded by the disposable Next child. Never record URLs, headers or bodies.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const { SMOKE_BACKEND, SMOKE_DIR, SMOKE_LOCAL } = process.env;
const original = global.fetch;
function flag(reason) {
  fs.appendFileSync(SMOKE_DIR + "/smoke-failures", reason + "\n");
}
global.fetch = async (input, options) => {
  const url = new URL(input.url || input);
  if (url.origin === SMOKE_LOCAL || url.origin === SMOKE_LOCAL.replace("127.0.0.1","localhost")) return original(input, options);
  if (process.env.SMOKE_OFFLINE === "1" || url.origin !== SMOKE_BACKEND || !SMOKE_BACKEND || /\/auth\/v1\/(signup|invite|recover|otp)/.test(url.pathname)) {
    flag("blocked outbound server request");
    throw Error("Smoke server outbound request refused");
  }
  const rpc = url.pathname.startsWith("/rest/v1/rpc/");
  if (url.pathname === "/rest/v1/payments" && (options?.method || input.method || "GET") === "GET") {
    const target = fs.readFileSync(SMOKE_DIR + "/payment-read-fault","utf8");
    if (target && url.searchParams.get("gym_id") === "eq." + target) {
      flag("intentional read outage");
      throw Error("SMK-10 interrupted payment read");
    }
  }
  let response;
  try {
    response = await original(input, { ...options, redirect: "error" });
  } catch (error) {
    flag("server fetch failed");
    throw error;
  }
  if (!response.ok) {
    const error = await response.clone().json().catch(() => ({}));
    // A single-row lookup may find no profile/workspace. Only SMK-05 expects an RPC denial.
    const missingRow = !rpc && response.status === 406 && error.code === "PGRST116" && /0 rows/.test(error.details);
    const over = url.pathname.endsWith("/rpc/record_payment_v1") && error.code === "22023" &&
      /exceeds known outstanding dues/.test(error.message);
    if (!missingRow && !over) flag("unexpected backend failure " + response.status);
  }
  return response;
};
