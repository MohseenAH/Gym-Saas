import { beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

const mockAuthState = {
  user: { id: "55555555-5555-4555-8555-555555555555", email: "user@gymapra.com" } as {
    id: string;
    email: string;
  } | null,
};

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: vi.fn(async () => mockAuthState.user),
  createClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
import { POST } from "@/app/api/storage/upload/route";
import { POST as remove } from "@/app/api/storage/remove/route";
import { POST as sign } from "@/app/api/storage/signed-url/route";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/storage/constants";

describe("SEC-05 Upload Route Resource Bounds & Auth", () => {
  beforeEach(() => {
    mockAuthState.user = { id: "55555555-5555-4555-8555-555555555555", email: "user@gymapra.com" };
  });

  it.each([["upload", POST], ["remove", remove], ["signed-url", sign]] as const)(
    "rejects anonymous %s before reading the body", async (route, handler) => {
    mockAuthState.user = null;
    const req = new Request("http://127.0.0.1/api/storage/" + route, {
      method: "POST",
      body: "unparsed-body",
    });
    const res = await handler(req);
    expect(res.status).toBe(401);
    expect(req.bodyUsed).toBe(false);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ success: false, error: "Authentication required." });
  });

  it("rejects oversized declared Content-Length with 413 before multipart parsing", async () => {
    const req = new Request("http://127.0.0.1/api/storage/upload", {
      method: "POST",
      headers: {
        "Content-Length": String(MAX_UPLOAD_REQUEST_BYTES + 1024),
        "Content-Type": "multipart/form-data; boundary=abc",
      },
      body: "small",
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  it("rejects invalid Content-Length header with 400", async () => {
    const req = new Request("http://127.0.0.1/api/storage/upload", {
      method: "POST",
      headers: { "Content-Length": "-5" },
      body: "small",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("rejects oversized streamed body even without Content-Length header", async () => {
    const hugeChunk = new Uint8Array(MAX_UPLOAD_REQUEST_BYTES + 2048);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(hugeChunk);
        controller.close();
      },
    });
    const req = new Request("http://127.0.0.1/api/storage/upload", {
      method: "POST",
      // @ts-expect-error Node fetch Request duplex option
      duplex: "half",
      body: stream,
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  it("rejects malformed multipart form data with 400", async () => {
    const req = new Request("http://127.0.0.1/api/storage/upload", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=missing" },
      body: "not-valid-multipart-data",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});

describe("SEC-05 Staging Integration Harness Isolation Guard", () => {
  it("refuses to run against production project isuuitopdcplbmsbboel", () => {
    const scriptPath = path.join(process.cwd(), "tests/integration/sec05-storage-staging.mjs");
    const res = spawnSync(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        TEST_SUPABASE_URL: "https://isuuitopdcplbmsbboel.supabase.co",
        TEST_SUPABASE_ANON_KEY: "dummy-anon",
        TEST_SUPABASE_SERVICE_ROLE_KEY: "dummy-service",
        CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
      },
      encoding: "utf8",
    });
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/Refusing to run against non-staging origin/i);
  });

  it("fails closed when CONFIRM_ISOLATED_TEST_PROJECT is missing", () => {
    const scriptPath = path.join(process.cwd(), "tests/integration/sec05-storage-staging.mjs");
    const res = spawnSync(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        TEST_SUPABASE_URL: "https://qlnixtidydervmkldiyw.supabase.co",
        TEST_SUPABASE_ANON_KEY: "dummy-anon",
        TEST_SUPABASE_SERVICE_ROLE_KEY: "dummy-service",
        CONFIRM_ISOLATED_TEST_PROJECT: "",
      },
      encoding: "utf8",
    });
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/Aborted/i);
  });
});
