import { version } from "../../package.json";

// scripts/wrangler.mjs replaces __COMMIT__ when it bundles; it is absent under Vitest and bare `wrangler dev`.
declare const __COMMIT__: string;

export const BUILD_ID = typeof __COMMIT__ === "string" ? __COMMIT__ : "dev";

export const VERSION_LABEL = `TambalBan Web versi ${version} (${BUILD_ID})`;
