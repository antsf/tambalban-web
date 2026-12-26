import { esc } from "./escape";
import { LEGACY_IMAGE_ORIGIN, PLAY_URL, SITE_URL } from "../lib/site";

/** image_url comes from contributors: only photos in our own storage are shown or linked. */
export function storedPhoto(url: string | null): string | null {
  if (!url) return null;
  try {
    const { protocol, origin } = new URL(url, SITE_URL);
    return protocol === "https:" && (origin === SITE_URL || origin === LEGACY_IMAGE_ORIGIN) ? url : null;
  } catch {
    return null;
  }
}

// Small typed string renderers, composed by Hono pages. `body` is authored HTML;
// user-facing text and attribute values always pass through esc, never a DSL.
export type ButtonVariant = "primary" | "outline" | "ghost" | "destructive";
export function button(label: string, opts: { variant?: ButtonVariant; type?: "button" | "submit"; action?: string; id?: string; className?: string; hidden?: boolean } = {}): string {
  return `<button type="${opts.type ?? "button"}" class="btn ${esc(opts.className ?? "")}" data-variant="${opts.variant ?? "primary"}"${opts.action ? ` data-action="${esc(opts.action)}"` : ""}${opts.id ? ` id="${esc(opts.id)}"` : ""}${opts.hidden ? " hidden" : ""}>${esc(label)}</button>`;
}
export function pageHeading(title: string, description: string): string {
  return `<header class="page-heading"><h1>${esc(title)}</h1><p>${esc(description)}</p></header>`;
}
/** In-app navigation: swap the page shell instead of reloading. */
export const BOOST = 'hx-boost="true" hx-target="#page-shell" hx-select="#page-shell" hx-swap="outerHTML"';
/** `current` "true" marks the section a page belongs to without claiming to be that page. */
export function navLink(href: string, label: string, current: boolean | "true", logout = false): string {
  return `<a href="${esc(href)}" class="nav-link"${current ? ` aria-current="${current === true ? "page" : current}"` : ""}${logout ? ' hx-boost="false"' : ` ${BOOST}`}>${esc(label)}</a>`;
}
export function field(id: string, label: string, value: string, opts: { type?: string; placeholder?: string; required?: boolean; optional?: boolean; hint?: string; autocomplete?: string } = {}): string {
  const input = `<input id="${esc(id)}" name="${esc(id)}" type="${esc(opts.type ?? "text")}" value="${esc(value)}" placeholder="${esc(opts.placeholder ?? "")}" class="input"${opts.required ? " required" : ""}${opts.autocomplete ? ` autocomplete="${esc(opts.autocomplete)}"` : ""}${opts.hint ? ` aria-describedby="${esc(id)}-hint"` : ""} />`;
  return `<div class="field"><label class="label" for="${esc(id)}">${esc(label)}${opts.optional ? ' <span class="optional">(opsional)</span>' : ""}</label>
    ${opts.type === "password" ? `<div class="input-wrap">${input}${reveal(id)}</div>` : input}
    ${opts.hint ? `<p id="${esc(id)}-hint" class="field-hint">${esc(opts.hint)}</p>` : ""}</div>`;
}
/** The eye on a password field. Its name stays; aria-pressed says whether the password shows. */
const reveal = (id: string) =>
  `<button type="button" class="reveal" data-action="toggle-password" aria-controls="${esc(id)}" aria-pressed="false" aria-label="Tampilkan password"><span class="eye">${icon('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</span><span class="eye-off">${icon('<path d="M9.9 5.2A9.7 9.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.9 3.8M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1a3 3 0 0 1-4.2-4.2M3 3l18 18"/>')}</span></button>`;
export function checkbox(id: string, label: string, checked: boolean): string {
  return `<label class="service-option"><input id="${esc(id)}" name="${esc(id)}" type="checkbox" value="true" class="checkbox" ${checked ? "checked" : ""} />${esc(label)}</label>`;
}
export function notice(message: string, kind: "error" | "success"): string {
  return `<div class="alert notice-${kind}"${kind === "error" ? ' role="alert"' : ' role="status"'}><p>${esc(message)}</p></div>`;
}
export const icon = (paths: string, size = 22) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const TABS = [
  ["/", "Peta", "home", '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'],
  ["/daftar", "Daftar", "daftar", '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>'],
  ["/profil", "Profil", "profil", '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4-6.5 8-6.5s7 2 8 6.5"/>'],
];
/** Phone navigation (under 960px). It sits inside #page-shell so a boosted swap keeps the current tab right. */
export function bottomNav(active: string): string {
  return `<nav class="bottom-nav" aria-label="Navigasi utama">${TABS.map(([href, label, key, paths]) =>
    `<a href="${href}" class="tab"${active === key ? ' aria-current="page"' : ""} ${BOOST}><span class="tab-icon">${icon(paths)}</span>${label}</a>`).join("")}</nav>`;
}
/** Icon only on phones, with "Kembali" from 960px. ui.js goes back in history when it can. */
export function backLink(href = "/"): string {
  return `<a class="page-back" href="${esc(href)}" data-action="back" ${BOOST}>${icon('<path d="M15 5l-7 7 7 7"/>', 24)}<span>Kembali</span></a>`;
}
/** Google's official badge file, unaltered: brand rules forbid redrawing it. */
export function playBadge(): string {
  return `<a class="play-badge" href="${PLAY_URL}" rel="noopener"><img src="/google-play-badge-id.png" width="145" height="56" alt="Dapatkan di Google Play" loading="lazy" /></a>`;
}
/** A static file, made once for PLAY_URL: remake it if the address changes. */
const playQr = (size: number) => `<img class="app-qr" src="/play-qr.svg" width="${size}" height="${size}" alt="Kode QR ke TambalBan di Google Play" loading="lazy" />`;
const APP_BANNERS = {
  float: "Cari tambal ban langsung dari HP Android kamu.",
  thin: "Untuk HP Android",
  card: "Pindai dengan HP Android, atau buka langsung.",
};
/** An invitation to the Android app on the map screen. ui.js says who is invited; CSS picks one of the three. */
export function appBanner(kind: keyof typeof APP_BANNERS): string {
  const media = kind === "card" ? playQr(120) : `<img class="app-logo" src="/icon.svg" width="36" height="36" alt="" />`;
  const text = `<strong>Pakai aplikasinya</strong><span>${APP_BANNERS[kind]}</span>`;
  const close = `<button type="button" class="app-close" data-action="app-close" aria-label="Tutup info aplikasi">${icon('<path d="M6 6l12 12M18 6 6 18"/>')}</button>`;
  // The thin bar has the badge beside the text; the floating ones have it underneath.
  const content = kind === "thin" ? `<p class="app-text">${text}</p>${playBadge()}` : `<div class="app-text">${text}${playBadge()}</div>`;
  return `<section class="app-banner app-${kind}" aria-label="Aplikasi Android">${media}${content}${close}</section>`;
}
/** The footer's code for desktop visitors. */
export function footerApp(): string {
  return `<div class="footer-app">${playQr(96)}<div><h2>Simpan TambalBan di HP</h2><p>Pindai kode ini dengan kamera HP Android, atau buka Google Play.</p></div>${playBadge()}</div>`;
}
/** A labelled 320×100 place for an ad, rendered only while ADS_ENABLED is "1". */
export function adSlot(tag: "li" | "div" = "div"): string {
  return `<${tag} class="ad-slot"><span class="ad-label">Iklan</span><div class="ad-box">Area iklan 320 × 100</div></${tag}>`;
}
