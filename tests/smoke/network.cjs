// Only loaded by the disposable Next child. Never record URLs, headers or bodies.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const { SMOKE_BACKEND, SMOKE_DIR, SMOKE_LOCAL } = process.env;
const original = global.fetch;
// Bound simultaneous staging connections from the disposable smoke server.
// Never retry a request. Concurrency suites use their own independent clients.
let available = 2;
const waiting = [];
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
  const expenseStage = url.pathname === "/rest/v1/rpc/create_expense_v1" ? "expense-create"
    : url.pathname === "/rest/v1/expenses" && (options?.method || input.method || "GET") === "GET"
      ? "expense-read" : null;
  if (url.pathname === "/rest/v1/payments" && (options?.method || input.method || "GET") === "GET") {
    const faultPath = SMOKE_DIR + "/payment-read-fault";
    const target = fs.existsSync(faultPath) ? fs.readFileSync(faultPath, "utf8") : "";
    if (target && url.searchParams.get("gym_id") === "eq." + target) {
      flag("intentional read outage");
      throw Error("SMK-10 interrupted payment read");
    }
  }
  const pooled = process.env.GYMAPRA_SMOKE_POOL === "1";
  if (pooled) {
    if (available) available--;
    else await new Promise(resolve => waiting.push(resolve));
  }
  let response;
  try {
    response = await original(input, { ...options, redirect: "error" });
  } catch (error) {
    const code = String(error.cause?.code || error.name).match(/^[a-zA-Z_0-9]{1,40}$/)?.[0] || "unknown";
    const kind = expenseStage || (rpc ? "rpc" : url.pathname.startsWith("/auth/") ? "auth" : "data");
    flag("server fetch failed " + kind + " " + code);
    throw error;
  } finally {
    if (pooled) {
      if (waiting.length) waiting.shift()();
      else available++;
    }
  }
  if (!response.ok) {
    const error = await response.clone().json().catch(() => ({}));
    // A single-row lookup may find no profile/workspace. Only SMK-05 expects an RPC denial.
    const missingRow = !rpc && response.status === 406 && error.code === "PGRST116" && /0 rows/.test(error.details);
    const over = url.pathname.endsWith("/rpc/record_payment_v1") && error.code === "22023" &&
      /exceeds known outstanding dues/.test(error.message);
    if (!missingRow && !over) flag("unexpected backend failure " + response.status + (expenseStage ? " " + expenseStage : ""));
  }
  return response;
};
