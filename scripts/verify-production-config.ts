import { resolveApiBaseUrl } from '../src/config/apiEndpoint';
import { resolveSupabaseBrowserConfig } from '../src/supabase/config';
// No values are printed: deployment must explicitly select its backend.
resolveApiBaseUrl(process.env.VITE_API_BASE_URL, true, false, 'https://destriataxservices.com');
console.log('Production API target validated.');

// The browser bundle must carry a public Supabase key (publishable or legacy anon), never a
// server-only key. Only issue codes are printed, never the configured values.
const browserSupabase = resolveSupabaseBrowserConfig(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, false);
if (!browserSupabase.configured) {
  console.error(`Browser Supabase configuration rejected: ${browserSupabase.issues.join(', ')}`);
  process.exit(1);
}
console.log('Browser Supabase configuration validated.');
