import { SITE_URL } from "../lib/site";
import { VERSION_LABEL } from "../lib/version";
import { esc } from "./escape";
import { BOOST, bottomNav, footerApp, navLink, notice, playBadge } from "./components";
export { esc } from "./escape";
export { field, checkbox } from "./components";

interface LayoutOptions {
  title: string;
  active: string;
  admin?: boolean;
  /** Admin screens: admin-only header with tabs; `back` turns it into a back bar on narrow screens. */
  adminShell?: { back?: { href: string; title: string; aside?: string } };
  user?: string;
  bodyClass?: string;
  scripts?: string[];
  inlineScripts?: string[];
  noContainer?: boolean;
  /** Load Leaflet (CSS + JS) for pages that render a map (`/` and the logged-in `/submit`). Off otherwise. */
  maps?: boolean;
  /** Meta description; a sensible default is used when omitted. */
  description?: string;
  /** Canonical URL for this page (absolute); omitted = no canonical tag. */
  canonical?: string;
  /** Raw JSON-LD blocks injected in <head>. */
  jsonLd?: string[];
  /** Raw HTML injected right before </head> — e.g. a page-scoped font <link>, so pages that
   * don't need it (most of the site) don't pay the extra request. */
  extraHead?: string;
}

const DEFAULT_DESCRIPTION =
  "Peta bengkel tambal ban terverifikasi di Indonesia. Cari tambalan ban terdekat dan kirim lokasi bengkel baru.";

export function layout(opts: LayoutOptions, body: string): string {
  const { title, active, admin = false, user, bodyClass = "", scripts = [], inlineScripts = [], noContainer = false, maps = false, description = DEFAULT_DESCRIPTION, canonical, jsonLd = [], extraHead = "" } = opts;
  const cdn = (src: string) => `<script src="${src}"></script>`;
  const inline = (code: string) => `<script>${code}</script>`;
  const pageUrl = canonical ?? `${SITE_URL}/`;
  const pageTitle = `${title} · TambalBan`;

  // A workshop's page belongs to the map.
  const link = (href: string, label: string, key: string) => navLink(href, label, active === key || (active === "detail" && key === "home" && "true"));

  const adminLinks = () =>
    link("/admin", "Antrian", "admin") + link("/admin/data", "Data", "data") + link("/admin/riwayat", "Riwayat", "history") + link("/admin/kualitas", "Kualitas data", "quality") +
    link("/admin/users", "Pengguna", "users") + link("/admin/reviews", "Ulasan", "reviews");

  // An admin session gets one way into the admin screens from public pages; they have their own tabs.
  const adminEntry = admin && !opts.adminShell && active !== "admin-login";
  // Phones navigate with three tabs at the bottom; detail, submit and sign-in pages have a back button instead.
  const hasTabs = !opts.adminShell && ["home", "daftar", "profil"].includes(active);

  const header = `
    <header class="site-header public-header">
      <div class="header-inner">
        <a href="/" class="wordmark" aria-label="TambalBan — peta bengkel">
          <img src="/icon.svg" width="34" height="34" alt="" />TambalBan
        </a>
        <div class="header-actions">
          <nav id="nav-desktop" aria-label="Navigasi utama">
            ${link("/", "Peta", "home")}${link("/submit", "Tambah bengkel", "submit")}${user ? link("/profil", "Profil", "profil") : link("/login", "Masuk", "login")}${adminEntry ? link("/admin", "Admin", "admin") : ""}
          </nav>
          ${playBadge()}
        </div>
      </div>
    </header>`;

  const back = opts.adminShell?.back;
  const adminHeader = () => `
    <header class="site-header admin-header${back ? " has-back" : ""}">
      <div class="header-inner">
        <a href="/" class="wordmark" aria-label="TambalBan — peta bengkel">
          <img src="/icon.svg" width="34" height="34" alt="" /><span class="wordmark-name">TambalBan</span><span class="admin-tag">Admin</span>
        </a>
        <nav class="admin-nav" aria-label="Navigasi admin">${adminLinks()}</nav>
        <a href="/api/admin/logout" class="nav-link admin-logout" hx-boost="false">Keluar</a>
      </div>
      ${back ? `<div class="back-bar"><a href="${esc(back.href)}" aria-label="Kembali" ${BOOST}>‹</a><h1>${esc(back.title)}</h1><span>${esc(back.aside ?? "")}</span></div>` : ""}
    </header>`;

  // HTMX restores the history element's innerHTML, not its attributes. Keep
  // the privacy opt-out inside that content so Back cannot drop the boundary.
  const privatePage = admin || user || ["login", "register"].includes(active);
  const main = `<main id="main" tabindex="-1"${privatePage ? ' hx-history="false"' : ""} class="${noContainer ? "" : "page-container"}">${body}</main>`;
  const footer = `
    <footer class="site-footer">
      ${opts.adminShell || active === "admin-login" ? "" : footerApp()}
      <span>Data: OpenStreetMap © kontributor (ODbL) & pengguna.</span><span>Hubungi bengkel untuk memastikan layanan dan jam buka.</span>
      ${adminEntry ? `<a href="/admin" class="footer-admin" ${BOOST}>Halaman admin</a>` : ""}
      <span class="site-version">${esc(VERSION_LABEL)}</span>
    </footer>`;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="description" content="${esc(description)}" />
  ${admin ? `<meta name="robots" content="noindex" />` : ""}
  ${canonical ? `<link rel="canonical" href="${esc(canonical)}" />` : ""}
  <meta name="theme-color" content="#FFFFFF" />
  <link rel="preload" href="/fonts/passion-one-700.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="TambalBan" />
  <meta property="og:title" content="${esc(pageTitle)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:image" content="${SITE_URL}/og-image.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="TambalBan — peta bengkel tambal ban terverifikasi di Indonesia" />
  <meta name="twitter:card" content="summary_large_image" />
  ${jsonLd.map((j) => `<script type="application/ld+json">${j}</script>`).join("\n")}
  <title>${esc(title)} · TambalBan</title>
  <style>@layer theme, base, legacy, components, utilities;</style>
  <link rel="stylesheet" href="/vendor/basecoat/1.0.2/basecoat.cdn.min.css" />
  <link rel="stylesheet" href="/tailwind.css" />
  ${maps ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />` : ""}
  ${cdn("https://unpkg.com/htmx.org@2.0.4")}
  ${cdn("https://unpkg.com/htmx.org@2.0.4/dist/ext/json-enc.js")}
  <script src="/vendor/basecoat/1.0.2/basecoat.min.js" defer></script>
  <script src="/ui.js" defer></script>
  ${maps ? `<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script src="/vendor/markercluster/1.5.3/leaflet.markercluster.js"></script>` : ""}
  ${extraHead}
</head>
<body class="font-barlow bg-brand-surface text-brand-onSurface ${bodyClass}">
  <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-brand-onSurface focus:shadow">
    Langsung ke konten utama
  </a>
  <div id="page-shell" hx-history-elt>
  ${opts.adminShell ? adminHeader() : header}
  <div id="toast" role="status" aria-live="polite" class="toast-region"></div>
  ${opts.adminShell ? '<button type="button" id="to-top" class="btn to-top" data-variant="outline" data-action="to-top" hidden>↑ Ke atas</button>' : ""}
  ${main}
  ${footer}
  ${hasTabs ? bottomNav(active) : ""}
  </div>
  ${scripts.map(cdn).join("\n")}
  ${inlineScripts.map(inline).join("\n")}
</body>
</html>`;
}

export function errorToast(message: string): string {
  return notice(message, "error");
}

export function successToast(message: string): string {
  return notice(message, "success");
}
