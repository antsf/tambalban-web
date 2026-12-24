/** @type {import('tailwindcss').Config} */
import tokens from "./tailwind.tokens.cjs";

export default {
  content: ["./src/**/*.ts"],
  theme: {
    extend: {
      // Admin-only typography tokens (/admin/users). Deliberately NOT the `sans`/`mono`
      // keys — Preflight applies `theme('fontFamily.sans')` to <html> globally, so
      // overriding those would change every page's default font, not just this one.
      // Values come from docs/design/tokens.json via tailwind.tokens.cjs (generated
      // by scripts/build-tokens.mjs) — edit the values there, not here.
      fontFamily: tokens.fontFamily,
      // Existing Android identity stays in the unchanged logo/icon assets. Web
      // actions use the approved emerald accent; semantic action utilities must
      // match Basecoat's CSS variables rather than retain a second purple UI theme.
      // A few tokens have no Android equivalent (the app has no hover states — touch UI — and
      // no light/dark "container" pairing for its error or rating-star colors); those are
      // marked "derived" in docs/design/tokens.json (color.android-legacy), not invented
      // arbitrarily here.
      colors: tokens.colors,
      // Utility classes on admin pages follow the same radius tokens as the components.
      borderRadius: { DEFAULT: "var(--radius-sm)", md: "var(--radius-md)", lg: "var(--radius-lg)", xl: "var(--radius-lg)" },
    },
  },
  plugins: [],
};
