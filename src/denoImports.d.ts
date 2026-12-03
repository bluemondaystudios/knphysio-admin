// supabase/functions/go-login imports supabase-js the way Supabase Edge Functions (Deno) do. For the app's type
// checks of its tests, that name means the app's own copy (the tests map it the same way in vite.config.ts).
declare module 'npm:@supabase/supabase-js@2' {
  export * from '@supabase/supabase-js';
}
