import type { Reporter, TestCase, TestError, TestResult, TestStep } from "@playwright/test/reporter";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

// Filter before the terminal and HTML reporters see step parameters or copy traces.
function redact(text: string) {
  return text.replace(/Smk!9-[a-f0-9-]+|[a-f0-9]{64}|eyJ[\w-]+\.[\w-]+\.[\w-]+/gi, "[redacted]");
}
function cleanError(error?: TestError) {
  if (!error) return;
  for (const key of ["message", "stack", "snippet", "value"] as const) {
    if (error[key]) error[key] = redact(error[key]);
  }
  cleanError(error.cause);
}
function cleanStep(step: TestStep) {
  step.title = redact(step.title);
  if (step.params) {
    for (const key of Object.keys(step.params)) {
      if (typeof step.params[key] === "string") step.params[key] = redact(step.params[key]);
      else delete step.params[key];
    }
  }
  cleanError(step.error);
}

export default class Redact implements Reporter {
  private failed = false;
  onStepBegin(_test: TestCase, _result: TestResult, step: TestStep) { cleanStep(step); }
  onStepEnd(_test: TestCase, _result: TestResult, step: TestStep) { cleanStep(step); }
  onError(error: TestError) { cleanError(error); }
  onTestEnd(_test: TestCase, result: TestResult) {
    result.errors.forEach(cleanError);
    for (const item of result.attachments) {
      if (item.name === "error-context" && item.path) {
        writeFileSync(item.path, redact(readFileSync(item.path, "utf8")));
      }
      if (item.name !== "trace" || !item.path) continue;
      const path = item.path;
      try {
        const files = unzipSync(readFileSync(path));
        // Keep timings, actions and stacks. Discard request bodies, cookies and resources.
        for (const name of Object.keys(files)) {
          if (name.endsWith(".network")) files[name] = new Uint8Array();
          else if (name.endsWith(".trace") || name.endsWith(".stacks"))
            files[name] = strToU8(redact(strFromU8(files[name])));
          else delete files[name];
        }
        writeFileSync(path, zipSync(files));
      } catch {
        this.failed = true;
        item.path = undefined;
        unlinkSync(path);
      }
    }
  }
  async onEnd() {
    if (this.failed) return { status: "failed" as const };
  }
}
