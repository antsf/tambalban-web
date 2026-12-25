/**
 * Public base URL for this worker: the custom domain (docs/decisions/0001-custom-domain.md).
 * The workers.dev host redirects page requests here; update public/robots.txt with it.
 */
export const SITE_URL = "https://tambalban.dpdns.org";

/** Photos submitted before the R2 migration are still served by Supabase Storage. */
export const LEGACY_IMAGE_ORIGIN = "https://xwqckmkjciptlbopmxjl.supabase.co";
