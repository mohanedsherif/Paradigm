import { createBrowserClient } from '@supabase/ssr';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ?? import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const requireSupabaseConfig = () => {
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase browser configuration.');
  }
};

export const createClient = () => {
  requireSupabaseConfig();

  return createBrowserClient(supabaseUrl, supabaseKey);
};
