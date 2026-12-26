import { app } from "./routes";
import { appD1 } from "./routes-d1";
import { SITE_URL } from "./lib/site";
import type { Env } from "./lib/env";

export { NominatimGate } from "./lib/nominatim";

// appD1 (the D1-backed bearer-token API for Android, Phase 2 of the Supabase -> D1
// migration — see specs/d1-migration-plan.md) is mounted alongside the existing
// Supabase-backed app, not merged into it, so it can be removed with a one-line revert
// if Phase 2 verification finds a problem.
app.route("/", appD1);

/** Page GETs on the old workers.dev host move to the custom domain; /api and /images stay so released apps and stored image URLs keep working. */
export function redirectFromWorkersDev(req: Request): Response | null {
  const url = new URL(req.url);
  if (!url.hostname.endsWith(".workers.dev") || req.method !== "GET") return null;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/images/")) return null;
  return Response.redirect(`${SITE_URL}${url.pathname}${url.search}`, 301);
}

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => redirectFromWorkersDev(req) ?? app.fetch(req, env, ctx),
};
