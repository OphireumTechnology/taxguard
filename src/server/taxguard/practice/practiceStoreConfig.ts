import { isSupabaseServerConfigured } from '../../supabase';
import { isProtectedOrMalformedDestination } from '../../../supabase/protectedDestination';

/**
 * The development-only durable practice routers (/api/practice, /api/cases, /api/vault,
 * /api/billing, /api/book-to-tax) answer only when TAXGUARD_PRACTICE_STORE=durable points at a
 * non-production project. Never in production; never either protected production project.
 */
export function practiceStoreConfigured(): boolean {
  if (process.env.NODE_ENV === 'production' || process.env.TAXGUARD_PRACTICE_STORE !== 'durable' || !isSupabaseServerConfigured()) return false;
  return !isProtectedOrMalformedDestination(process.env.SUPABASE_URL);
}

/** Enable Stage 01 independently after its production database prerequisites are verified. */
export function onboardingStoreConfigured(): boolean {
  return practiceStoreConfigured() ||
    (process.env.NODE_ENV === 'production' && process.env.TAXGUARD_STAGE_ONE_STORE === 'durable' && isSupabaseServerConfigured());
}
