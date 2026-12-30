import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

export class StorageServiceConfigError extends Error {
  constructor(message = "Storage service role configuration is missing on the server.") {
    super(message);
    this.name = "StorageServiceConfigError";
  }
}

/**
 * Narrowly scoped server-only Supabase Storage admin client.
 * MUST only be called after explicit user authentication, role/branch
 * authorization, and entity ownership validation.
 */
export function createStorageAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serverKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serverKey) {
    throw new StorageServiceConfigError();
  }

  return createSupabaseClient(url, serverKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
