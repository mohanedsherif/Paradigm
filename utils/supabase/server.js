import { createServerClient } from '@supabase/ssr';

// This helper is server-only. It deliberately reads no browser-exposed
// environment variable and uses the publishable key for cookie-bound auth.
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;

const requireSupabaseConfig = () => {
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase server configuration.');
  }
};

export const createClient = (cookieStore) => {
  requireSupabaseConfig();

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        if (typeof cookieStore.setAll === 'function') {
          cookieStore.setAll(cookiesToSet);
          return;
        }

        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      }
    }
  });
};
