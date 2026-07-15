import { createClient } from './server.js';

export const refreshSession = async (cookieStore) => {
  const supabase = createClient(cookieStore);

  await supabase.auth.getUser();

  return supabase;
};
