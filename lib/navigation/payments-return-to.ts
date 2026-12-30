const DUMMY_ORIGIN = "https://gymapra.local";

const ALLOWED_PAYMENTS_QUERY_KEYS = new Set(["branchId", "memberId", "view"]);

/**
 * Strictly validates an incoming `returnTo` parameter for handing a user back
 * from `/app/[gymId]/memberships` to `/app/[gymId]/payments`.
 *
 * Rejects control chars, backslashes, protocol-relative URLs, external origins,
 * schemes (e.g. `javascript:`), encoded slash/dot traversal (`%2f`, `%2e`, `%5c`),
 * raw `..` segments, cross-gym paths, and non-payments paths.
 */
export function validatePaymentsReturnTo(
  raw: string | null | undefined,
  gymId: string
): string | null {
  if (!raw || typeof raw !== "string" || !gymId) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject control characters, backslashes, and protocol-relative prefixes
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.includes("\\")) return null;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;

  // Reject scheme prefixes or encoded traversal/delimiter bypasses
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("javascript:") ||
    lower.includes("data:") ||
    lower.includes("http:") ||
    lower.includes("https:") ||
    lower.includes("%2e") ||
    lower.includes("%2f") ||
    lower.includes("%5c") ||
    lower.includes("..")
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, DUMMY_ORIGIN);
  } catch {
    return null;
  }

  const expectedPathname = `/app/${gymId}/payments`;
  if (parsed.origin !== DUMMY_ORIGIN) return null;
  if (parsed.pathname !== expectedPathname) return null;

  return `${parsed.pathname}${parsed.search}`;
}

/**
 * Constructs a trusted Payments-page `returnTo` path from the verified `gymId`
 * and an allowlisted subset of current Payments route query parameters.
 */
export function buildPaymentsReturnTo(params: {
  gymId: string;
  searchParams?: URLSearchParams | Record<string, string | null | undefined>;
}): string {
  const basePath = `/app/${params.gymId}/payments`;
  const out = new URLSearchParams();

  if (params.searchParams instanceof URLSearchParams) {
    for (const [key, value] of params.searchParams.entries()) {
      if (ALLOWED_PAYMENTS_QUERY_KEYS.has(key) && value && value.trim()) {
        out.set(key, value.trim());
      }
    }
  } else if (params.searchParams) {
    for (const [key, value] of Object.entries(params.searchParams)) {
      if (ALLOWED_PAYMENTS_QUERY_KEYS.has(key) && value && value.trim()) {
        out.set(key, value.trim());
      }
    }
  }

  const query = out.toString();
  return query ? `${basePath}?${query}` : basePath;
}
