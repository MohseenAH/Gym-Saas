/**
 * Bounded range-based pagination helper for Supabase PostgREST queries.
 * Prevents silent 1,000-row truncation while bounding peak memory and signaling
 * cleanly if a table exceeds `pageSize * maxPages` (default 50,000 rows).
 */

export interface PaginatedFetchResult<T> {
  data: T[];
  error: { message: string } | null;
  truncated: boolean;
  pagesFetched: number;
}

// Only a successful, complete read can establish zero transactions.
export function isCompleteRead(result: {
  data: unknown;
  error: unknown;
  truncated?: boolean;
  count?: number | null;
}): boolean {
  return !result.error && !result.truncated && Array.isArray(result.data) &&
    (result.count == null || result.count === result.data.length);
}

export interface RangeCapableQuery {
  range: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
}

export async function fetchAllPaginatedRows<T>(
  buildQuery: () => RangeCapableQuery,
  options: { pageSize?: number; maxPages?: number } = {}
): Promise<PaginatedFetchResult<T>> {
  const pageSize = Math.max(1, Math.min(options.pageSize ?? 1000, 1000));
  const maxPages = Math.max(1, options.maxPages ?? 50);

  const collected: T[] = [];
  const seenIds = new Set<string>();
  let pagesFetched = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    let response;
    try {
      response = await buildQuery().range(from, to);
    } catch {
      return { data: collected, error: { message: "Page request failed" }, truncated: false, pagesFetched };
    }
    const { data, error } = response;

    if (error || !Array.isArray(data)) {
      return {
        data: collected,
        error: error ?? { message: "Missing page data" },
        truncated: false,
        pagesFetched,
      };
    }

    pagesFetched += 1;
    const batch = data as T[];
    for (const row of batch) {
      const maybeId = (row as { id?: unknown })?.id;
      if (typeof maybeId === "string" && maybeId.length > 0) {
        if (seenIds.has(maybeId)) continue;
        seenIds.add(maybeId);
      }
      collected.push(row);
    }

    if (batch.length < pageSize) {
      return {
        data: collected,
        error: null,
        truncated: false,
        pagesFetched,
      };
    }

    if (page === maxPages - 1) {
      truncated = true;
    }
  }

  return {
    data: collected,
    error: null,
    truncated,
    pagesFetched,
  };
}
