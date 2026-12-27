export interface Env {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_PASSWORD: string;
  ADMIN_SESSION_SECRET: string;
  /** "0" turns the shared-password admin login off, once named admins exist (ADR 0003). */
  ADMIN_SHARED_PASSWORD?: string;
  /** Password-reset mail goes out through this Gmail account. Either one unset hides "Lupa password?". */
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
  NOMINATIM_USER_AGENT?: string;
  /** The Durable Object that spaces every Nominatim request (lib/nominatim.ts). */
  NOMINATIM_GATE?: DurableObjectNamespace;
  /** "1" shows the labelled ad slots. Off otherwise: no ad script and no CSP change come with it. */
  ADS_ENABLED?: string;
  /** D1 migration — see specs/d1-migration-plan.md. Live for admin routes + public map/search (Phase 4c); auth/submit still on Supabase. */
  DB: D1Database;
  /** R2 migration (Phase 4b) — replaces Supabase Storage's `workshops` bucket. Served publicly via GET /images/workshops/:key (lib/r2.ts), not R2's own r2.dev domain. */
  WORKSHOPS_BUCKET: R2Bucket;
  /** R2 migration (Phase 4b) — replaces Supabase Storage's `avatars` bucket. Served publicly via GET /images/avatars/:key. */
  AVATARS_BUCKET: R2Bucket;
}
