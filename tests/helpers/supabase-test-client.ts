import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  assertStagingEnvironment,
  createStagingOriginPinnedFetch,
} from "./staging-env.mjs";

export const HOSTED_TEST_APPROVAL_ENV = "GYMAPRA_HOSTED_TEST_APPROVED";
export const HOSTED_TEST_APPROVAL_VALUE = "YES_STAGING_HOSTED_TESTS";

function createPinnedClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: createStagingOriginPinnedFetch(),
    },
  });
}

/**
 * Returns an origin-pinned anon Supabase client pointing strictly to the approved
 * isolated staging project (qlnixtidydervmkldiyw). Never loads `.env.local`.
 */
export function getTestSupabaseClient(): SupabaseClient {
  const { supabaseUrl, anonKey } = assertStagingEnvironment({
    requireServiceKey: false,
    approvalEnv: HOSTED_TEST_APPROVAL_ENV,
    expectedApproval: HOSTED_TEST_APPROVAL_VALUE,
  });
  return createPinnedClient(supabaseUrl, anonKey);
}

/**
 * Returns origin-pinned staging anon + service-role clients and a factory for
 * authenticated test-user clients after verifying staging config and explicit approval.
 */
export function getIsolatedStagingClients(): {
  supabaseUrl: string;
  anonKey: string;
  serviceClient: SupabaseClient;
  anonClient: SupabaseClient;
  createAnonSessionClient: () => SupabaseClient;
} {
  const { supabaseUrl, anonKey, serviceKey } = assertStagingEnvironment({
    requireServiceKey: true,
    approvalEnv: HOSTED_TEST_APPROVAL_ENV,
    expectedApproval: HOSTED_TEST_APPROVAL_VALUE,
  });
  return {
    supabaseUrl,
    anonKey,
    serviceClient: createPinnedClient(supabaseUrl, serviceKey!),
    anonClient: createPinnedClient(supabaseUrl, anonKey),
    createAnonSessionClient: () => createPinnedClient(supabaseUrl, anonKey),
  };
}
