import { createBrowserClient } from '@supabase/ssr';

// Paradigm's browser build is Vite. Only explicitly browser-safe VITE_
// variables may be read here; server or cross-framework fallbacks are unsafe.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const requireSupabaseConfig = () => {
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase browser configuration.');
  }
};

export const createClient = () => {
  requireSupabaseConfig();

  return createBrowserClient(supabaseUrl, supabaseKey);
};
