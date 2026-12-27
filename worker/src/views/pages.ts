import { esc, layout, errorToast, field, checkbox } from "./layout";
import { BOOST, adSlot, appBanner, backLink, button, icon, notice, pageHeading, playBadge, storedPhoto } from "./components";
import { SITE_URL } from "../lib/site";
import { VERSION_LABEL } from "../lib/version";
import type { ListFilter, OwnSubmissionRow } from "../lib/d1";
import { CLOSED_STATES, REQUEST_TITLES, sameNumber, TWIN_METERS, type ChangeSet, type ClosedState, type OwnChange, type Point } from "../lib/changes";
import type { Workshop, AdminUser, Review } from "../lib/supabase";

export const SERVICE_LABELS: Array<[keyof Pick<Workshop, "motorcycle_tyres" | "car_tyres" | "truck_tyres" | "tubeless_repair" | "vulcanizer" | "balancing" | "spooring" | "roadside_service">, string]> = [
  ["motorcycle_tyres", "Ban motor"],
  ["car_tyres", "Ban mobil"],
  ["truck_tyres", "Ban truk"],
  ["tubeless_repair", "Tambal tubeless"],
  ["vulcanizer", "Vulkanisir"],
  ["balancing", "Balancing"],
  ["spooring", "Spooring"],
  ["roadside_service", "Servis panggilan"],
];

// Offered when location is unavailable: a city is one tap and needs no geocoding request.
const CITY_SHORTCUTS: Array<[string, number, number]> = [["Jakarta", -6.1754, 106.8272], ["Surabaya", -7.2575, 112.7521], ["Bandung", -6.9175, 107.6191], ["Semarang", -6.9932, 110.4203]];
const LOCATE_ICON = icon('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>');
const SEARCH_ICON = icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const CLEAR_ICON = icon('<path d="M6 6l12 12M18 6 6 18"/>', 20);
const PHONE_ICON = icon('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>');
const ROUTE_ICON = icon('<path d="M9 19v-7a3 3 0 0 1 3-3h7"/><path d="m15 5 4 4-4 4"/>');
const CHEVRON_ICON = icon('<path d="m9 5 7 7-7 7"/>');
const PIN_ICON = icon('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');
const PLUS_ICON = icon('<path d="M12 5v14M5 12h14"/>');
const BACK_ICON = icon('<path d="M15 5l-7 7 7 7"/>', 24);
const CAMERA = '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>';
const CAMERA_ICON = icon(CAMERA, 28);
const ADD_ICON = icon('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>');
const DOWNLOAD_ICON = icon('<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/>');
const SHIELD_ICON = icon('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>');
const LOGOUT_ICON = icon('<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>');
const cityChips = () => `<div class="city-chips" role="group" aria-label="Pilih kota">${CITY_SHORTCUTS.map(([city, lat, lon]) => `<button type="button" class="chip" data-action="city" data-city="${city}" data-lat="${lat}" data-lon="${lon}">${city}</button>`).join("")}</div>`;
const filled = (value: string | null | undefined): value is string => !!value?.trim();

// Phones: map above, panel below. From 960px: panel on the left. ui.js switches data-view (intro, results, where).
export function homePage(session: { email: string | null; admin: boolean } = { email: null, admin: false }, ads = false): string {
  const body = `
    ${appBanner("thin")}
    <div class="discovery" data-view="intro">
      <div class="sheet-col">
        <div class="panel-head">
          <p class="panel-brand"><img src="/icon.svg" width="24" height="24" alt="" />TambalBan</p>
          <h1>Ban bocor?</h1>
          <p class="panel-lede">Cari tambal ban terdekat, lalu telepon atau datangi.</p>
          <button type="button" class="btn locate-cta" data-variant="primary" data-action="locate">${LOCATE_ICON}Cari di sekitar saya</button>
        </div>
        <div class="search-bar">
          <button type="button" class="search-back" data-action="search-close" aria-label="Tutup pencarian">${icon('<path d="m15 5-7 7 7 7"/>')}</button>
          <form id="discovery-search" class="search-box" role="search" action="/daftar">
            ${SEARCH_ICON}
            <input id="q" name="q" type="search" class="input" aria-label="Cari nama bengkel, alamat, atau kota" placeholder="Nama, alamat, atau kota" autocomplete="off" enterkeyhint="search" />
            <button type="button" id="search-clear" class="search-clear" data-action="search-clear" aria-label="Hapus pencarian" hidden>${CLEAR_ICON}</button>
          </form>
          <p id="suggest-status" class="sr-only" role="status"></p>
          <div id="suggest" class="suggest" hidden></div>
        </div>
        <p id="location-status" role="status" aria-live="polite"></p>
        <div id="map-status" aria-busy="true"><p id="map-hint" role="status" aria-live="polite">Memuat lokasi bengkel…</p><button id="retry-map" type="button" class="btn" data-variant="outline" data-action="retry-map" hidden>Coba lagi</button></div>
        <div id="discovery-panel" class="panel-body" tabindex="-1">
          <div class="view-where">
            <h2>Kamu di mana?</h2>
            <button type="button" class="search-launch" data-action="search-open" aria-label="Cari nama bengkel, alamat, atau kota">${SEARCH_ICON}<span>Nama, alamat, atau kota</span></button>
            ${cityChips()}
            <button type="button" id="where-retry" class="where-retry" data-action="locate" hidden>${LOCATE_ICON}<span id="where-retry-label"></span></button>
          </div>
          <section class="view-results" aria-labelledby="count">
            <header class="results-heading"><h2 id="count" aria-live="polite">Memuat bengkel…</h2><p id="distance-note"></p></header>
            <ul id="results-list" aria-label="Daftar bengkel"></ul>
            <p class="results-footnote">Jam buka dan layanan dapat berubah. Konfirmasi dulu ke bengkel.</p>
          </section>
        </div>
      </div>
      <section class="map-panel" aria-label="Peta lokasi bengkel">
        <div id="map" data-map="discovery" role="region" aria-label="Peta bengkel terverifikasi"></div>
        <button type="button" class="map-locate" data-action="locate" aria-label="Cari di sekitar saya">${LOCATE_ICON}</button>
        ${appBanner("float")}${appBanner("card")}
      </section>
      ${ads ? `<template id="ad-row">${adSlot("li")}</template>` : ""}
      <noscript><p class="alert">Peta memerlukan JavaScript. Aktifkan JavaScript, atau <a href="/daftar">cari lewat Daftar bengkel</a>.</p></noscript>
    </div>`;
  return layout({ title: "Peta", active: "home", maps: true, bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function workshopDetailPage(
  w: Workshop | null,
  session: { email: string | null; admin: boolean } = { email: null, admin: false },
  ads = false,
): string {
  if (!w) {
    return layout(
      { title: "Bengkel tidak ditemukan", active: "", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined },
      `<div class="auth-page">${backLink()}</div><div class="mx-auto max-w-md rounded-xl border border-brand-divider bg-white p-8 text-center"><h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Bengkel tidak ditemukan</h1><p class="mb-6 text-sm text-brand-textSecondary">Data tidak tersedia atau belum terverifikasi.</p><a href="/" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Kembali ke peta</a></div>`,
    );
  }

  const point = Number.isFinite(w.lat) && Number.isFinite(w.lon);
  const photo = storedPhoto(w.image_url);
  const services = SERVICE_LABELS.filter(([k]) => w[k]).map(([, label]) => label);
  // Only what is filled gets a row; what is missing is named once, below.
  const rows: Array<[string, string | null]> = [
    [filled(w.address) ? "Alamat" : "Daerah", [w.address, w.district, w.city, w.province].filter(filled).join(", ")],
    ["Telepon", w.phone],
    ["WhatsApp", w.whatsapp],
    ["Jam buka", w.opening_hours],
    ["Website", w.website],
    ["Instagram", w.instagram],
  ];
  // ui.js shows the copy button where the browser can copy. An area alone is not an address.
  const copy = (label: string, v: string) => label === "Alamat"
    ? `<button type="button" class="link-button copy-address" data-action="copy-address" data-address="${esc(v)}" hidden>Salin alamat</button>` : "";
  const data = rows.filter(([, v]) => filled(v)).map(([label, v]) => `<div><dt>${label}</dt><dd>${esc(v!)}${copy(label, v!)}</dd></div>`).join("")
    + (services.length ? `<div><dt>Layanan</dt><dd class="detail-services">${services.map((name) => `<span class="tag">${esc(name)}</span>`).join("")}</dd></div>` : "");
  // The six details of spec F3: one summary says how many are filled and names the rest.
  const details: Array<[string, boolean]> = [
    ["alamat", filled(w.address)],
    ["telepon", filled(w.phone)],
    ["WhatsApp", filled(w.whatsapp)],
    ["jam buka", filled(w.opening_hours)],
    ["layanan", services.length > 0],
    ["foto", !!photo],
  ];
  const gaps = details.filter(([, has]) => !has).map(([name]) => name);
  const have = details.length - gaps.length;

  // One yellow action: Telepon, else WhatsApp, else the route.
  const call = filled(w.phone);
  const chat = filled(w.whatsapp) ? w.whatsapp.replace(/\D/g, "").replace(/^0/, "62").replace(/^8/, "628") : "";
  const actions = [
    call ? `<a class="contact-link utama" href="tel:${esc(w.phone!)}">${PHONE_ICON}Telepon</a>` : "",
    chat ? `<a class="contact-link${call ? "" : " utama"}" target="_blank" rel="noopener noreferrer" href="https://wa.me/${chat}">WhatsApp</a>` : "",
    point ? `<a class="contact-link${call || chat ? "" : " utama"}" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${w.lat},${w.lon}">${ROUTE_ICON}${call || chat ? "Rute" : "Tunjukkan rute"}</a>` : "",
  ].join("");
  const at = point ? ` data-lat="${w.lat}" data-lon="${w.lon}"` : "";

  const suggest = `/workshops/${esc(w.id)}/usul`;
  // In the column on a wide screen, over the map on a phone: CSS shows one of the two.
  const addPhoto = (attrs: string) => `<a ${attrs} href="${suggest}#foto" ${BOOST}>${icon(CAMERA, 20)}Tambah foto</a>`;
  const map = point ? `<div class="detail-map" data-map="detail" data-id="${esc(w.id)}"${at} role="region" aria-label="Peta lokasi ${esc(w.name)}"></div>` : "";
  const body = `
    <div class="detail-page${photo ? " has-photo" : ""}"${at}>
      <div class="detail-col">
        ${backLink()}
        ${photo ? `<figure class="detail-photo"><img src="${esc(photo)}" alt="Foto ${esc(w.name)}" width="800" height="600" /></figure>` : ""}
        <header class="detail-head">
          <div class="detail-title"><h1>${esc(w.name)}</h1><span class="patok detail-post" hidden></span></div>
          <p class="detail-tags"><span class="tag">Sumber: ${w.source === "osm" ? "OpenStreetMap" : "kontributor"}</span><span class="tag detail-straight" hidden>Jarak garis lurus</span></p>
        </header>
        ${data ? `<dl class="detail-data">${data}</dl>` : ""}
        <div class="contact-links aksi action-bar">${actions}</div>
        <div class="detail-missing${gaps.length ? "" : " is-complete"}"><p><strong>Data terisi ${have} dari ${details.length}.</strong>${gaps.length ? ` Belum ada data: ${new Intl.ListFormat("id").format(gaps)}.` : ""}</p><progress max="${details.length}" value="${have}" aria-hidden="true"></progress><a class="btn suggest-link" data-variant="outline" href="${suggest}" ${BOOST}>${gaps.length ? "Bantu lengkapi" : "Usulkan perubahan"}</a></div>
        ${photo ? "" : addPhoto('class="btn add-photo" data-variant="outline"')}
        <p class="report-links">${[point ? ["lokasi", "Lokasi pin salah?"] : null, ["tutup", "Sudah tutup?"], ["ganda", "Data ganda?"]]
          .map((link) => (link ? `<a class="pin-link" href="${suggest}/${link[0]}" ${BOOST}>${link[1]}</a>` : "")).join("")}</p>
        ${ads ? adSlot() : ""}
      </div>
      ${photo || !map ? map : `<div class="detail-map-wrap">${map}${addPhoto('class="map-photo-link"')}</div>`}
    </div>`;

  const jsonLd = [
    JSON.stringify({
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      name: w.name,
      url: `${SITE_URL}/workshops/${w.id}`,
      image: photo ? new URL(photo, SITE_URL).href : undefined,
      ...(w.phone ? { telephone: w.phone } : {}),
      ...(w.address || w.city || w.province
        ? {
            address: {
              "@type": "PostalAddress",
              streetAddress: w.address ?? undefined,
              addressLocality: w.city ?? undefined,
              addressRegion: w.province ?? undefined,
              addressCountry: "ID",
            },
          }
        : {}),
      ...(w.lat !== undefined && w.lon !== undefined
        ? { geo: { "@type": "GeoCoordinates", latitude: w.lat, longitude: w.lon } }
        : {}),
      // "<" escaped: contributor text must not be able to close the script element.
    }).replace(/</g, "\\u003c"),
  ];

  return layout({ title: w.name, active: "detail", maps: point, admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col", canonical: `${SITE_URL}/workshops/${w.id}`, jsonLd }, body);
}

/** `flash` is a finished notice. `next` is validated by the routes: Profil or a suggestion form. */
export function loginPage(flash = "", session: { email: string | null; admin: boolean } = { email: null, admin: false }, next?: string, canReset = false): string {
  const body = `
    <div class="auth-page">
      ${backLink()}
      ${pageHeading("Masuk", "Akun yang sama berlaku di aplikasi Android maupun web.")}
      ${flash}
      <form hx-post="/api/auth/login" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, autocomplete: "current-password" })}
        ${next ? `<input type="hidden" name="next" value="${esc(next)}" />` : ""}
        ${button("Masuk", { type: "submit", className: "full-width" })}
      </form>
      ${canReset ? `<p class="mt-4 text-center text-sm"><a href="/lupa-password" class="font-medium text-brand-primary underline">Lupa password?</a></p>` : ""}
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Belum punya akun?
        <a href="/register${next ? `?next=${esc(next)}` : ""}" class="font-medium text-brand-primary underline">Daftar</a></p>
    </div>`;
  return layout({ title: "Masuk", active: "login", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function forgotPasswordPage(session: { email: string | null; admin: boolean }): string {
  const body = `
    <div class="auth-page">
      ${backLink()}
      ${pageHeading("Lupa password", "Kami kirim link untuk membuat password baru ke email kamu.")}
      <form hx-post="/api/auth/forgot" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${button("Kirim link", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm"><a href="/login" class="font-medium text-brand-primary underline">Kembali ke Masuk</a></p>
    </div>`;
  return layout({ title: "Lupa password", active: "login", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

/** `token` is null when the link is old, changed or used. */
export function resetPasswordPage(token: string | null, session: { email: string | null; admin: boolean }): string {
  const form = token
    ? `<form hx-post="/api/auth/reset" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("password", "Password baru (min. 8 karakter)", "", { type: "password", required: true, autocomplete: "new-password" })}
        <input type="hidden" name="token" value="${esc(token)}" />
        ${button("Simpan password", { type: "submit", className: "full-width" })}
      </form>`
    : `<p class="text-center">Link ini sudah tidak berlaku. <a href="/lupa-password" class="font-medium text-brand-primary underline">Minta link baru</a></p>`;
  const body = `
    <div class="auth-page">
      ${backLink()}
      ${pageHeading("Password baru", "Berlaku di web dan aplikasi Android.")}
      ${form}
    </div>`;
  return layout({ title: "Password baru", active: "login", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function registerPage(error?: string, session: { email: string | null; admin: boolean } = { email: null, admin: false }, next?: string): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="auth-page">
      ${backLink(next ? `/login?next=${next}` : "/login")}
      ${pageHeading("Daftar akun", "Bantu melengkapi peta tambal ban di sekitar Anda.")}
      ${err}
      <form hx-post="/api/auth/register" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, hint: "Minimal 8 karakter.", autocomplete: "new-password" })}
        ${next ? `<input type="hidden" name="next" value="${esc(next)}" />` : ""}
        ${button("Daftar", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Sudah punya akun?
        <a href="/login${next ? `?next=${esc(next)}` : ""}" class="font-medium text-brand-primary underline">Masuk</a></p>
    </div>`;
  return layout({ title: "Daftar", active: "register", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function submitPage(loggedInEmail: string | null, isAdmin = false, error?: string, name = ""): string {
  if (!loggedInEmail) {
    const body = isAdmin
      ? `
      <div class="mx-auto max-w-sm rounded-xl border border-brand-divider bg-white p-8 text-center">
        <h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Sesi admin terpisah dari akun kontributor</h1>
        <p class="mb-6 text-sm text-brand-textSecondary">Sesi admin hanya untuk peninjauan. Untuk menambah bengkel, masuk dengan akun kontributor (email & password yang sama di aplikasi Android).</p>
        <a href="/login" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk sebagai kontributor</a>
        <p class="mt-3 text-sm text-brand-textSecondary">Belum punya akun? <a href="/register" class="font-medium text-brand-primary underline">Daftar</a></p>
      </div>`
      : `
      <div class="mx-auto max-w-sm rounded-xl border border-brand-divider bg-white p-8 text-center">
        <h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Masuk dulu untuk menambah</h1>
        <p class="mb-6 text-sm text-brand-textSecondary">Setiap tambahan tercatat atas nama akunmu.</p>
        <a href="/login" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk</a>
        <p class="mt-3 text-sm text-brand-textSecondary">Belum punya akun? <a href="/register" class="font-medium text-brand-primary underline">Daftar</a></p>
      </div>`;
    return layout({ title: "Tambah bengkel", active: "submit", admin: isAdmin, bodyClass: "flex min-h-screen flex-col" }, `<div class="auth-page">${backLink()}</div>${body}`);
  }
  const err = error ? errorToast(error) : "";
  const services = SERVICE_LABELS.map(([k, label]) => checkbox(k, label, false)).join("");
  const hidden = (id: string) => `<input type="hidden" id="${id}" name="${id}" />`;
  // Two steps on a phone (data-step, switched by ui.js), side by side from 960px. The pin is the map's centre.
  const body = `
    <div class="add-flow" data-step="1">
      <div class="add-form">
        <header class="add-head">
          ${backLink("/daftar")}
          <button type="button" class="page-back step-back" data-action="step-back">${BACK_ICON}<span>Kembali</span></button>
          <h1 id="add-title" tabindex="-1">Tambah bengkel</h1>
          <span id="add-count" class="add-count">1 dari 2</span>
        </header>
        ${err}
        <div class="add-search">
          <label for="addr" class="sr-only">Cari alamat atau nama jalan</label>
          <input id="addr" type="search" class="input" placeholder="Cari alamat atau nama jalan" autocomplete="off" />
          <button type="button" class="btn" data-variant="outline" data-action="geocode">Cari</button>
          <p id="geocode-msg" aria-live="polite"></p>
        </div>
        <section class="add-where" aria-labelledby="where-title">
          <h2 id="where-title" tabindex="-1">Bengkelnya di sini?</h2>
          <p id="pick-note" aria-live="polite">Geser peta sampai pin tepat di bengkel.</p>
          <div id="duplicate" role="status"></div>
          <div id="add-actions" class="add-actions action-bar">
            <a id="duplicate-same" class="btn" data-variant="outline" hidden>Ya, sama</a>
            <button type="button" class="btn" data-variant="primary" data-action="step-next">Lanjut</button>
          </div>
        </section>
        <form class="add-data" hx-post="/api/submissions" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]">
          <p class="pin-chip">${PIN_ICON}<span id="pin-label">Pin di titik yang dipilih</span><button type="button" class="link-button" data-action="step-back">Ubah</button></p>
          ${["lat", "lon", "city", "district", "province", "image_url"].map(hidden).join("")}
          <div class="sr-only" aria-hidden="true">
            <label for="hp_company">Nama perusahaan</label>
            <input id="hp_company" name="hp_company" type="text" tabindex="-1" autocomplete="off" />
          </div>
          <div class="field">
            <span class="label">Foto <span class="optional">(opsional)</span></span>
            <label class="photo-drop">
              <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" />
              ${CAMERA_ICON}<span><strong>Pilih foto</strong><span>Foto dari seberang jalan supaya mudah dikenali</span></span>
            </label>
            <p id="photo-status" role="status" class="field-hint"></p>
          </div>
          ${field("name", "Nama bengkel", name, { placeholder: "Contoh: Tambal Ban Jaya", required: true, autocomplete: "organization" })}
          ${field("address", "Alamat", "", { placeholder: "Contoh: Jl. Radio Dalam No. 1", optional: true, autocomplete: "street-address" })}
          <div>
            ${field("phone", "Telepon", "", { type: "tel", placeholder: "08xx", optional: true, autocomplete: "tel" })}
            ${checkbox("phone_is_whatsapp", "Nomor ini juga WhatsApp", false)}
          </div>
          ${field("opening_hours", "Jam buka", "", { placeholder: "Contoh: 07.00–21.00 atau 24 jam", optional: true })}
          <fieldset class="add-services"><legend>Layanan</legend><div>${services}</div></fieldset>
          <div class="action-bar"><p>Tampil di peta setelah diperiksa admin.</p>${button("Kirim untuk ditinjau", { type: "submit", className: "full-width" })}</div>
        </form>
      </div>
      <div class="add-map">
        <div id="pick" data-map="drop" role="region" aria-label="Peta lokasi bengkel baru"></div>
        <svg class="center-pin" aria-hidden="true" width="48" height="60" viewBox="0 0 48 60"><path d="M24 58S44 36 44 22A20 20 0 0 0 4 22c0 14 20 36 20 36z"/><circle cx="24" cy="22" r="7"/></svg>
        <button type="button" class="map-locate" data-action="locate" aria-label="Pakai lokasi saya">${LOCATE_ICON}</button>
      </div>
    </div>`;
  return layout({ title: "Tambah bengkel", active: "submit", admin: isAdmin, user: loggedInEmail ?? undefined, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

type PageSession = { email: string | null; admin: boolean };

/** "Lengkapi atau perbarui data" (F5): what is published, under the sender's own waiting request. */
export function changePage(w: Workshop, pending: { changes: ChangeSet; note: string | null } | null, session: PageSession): string {
  const waiting = pending?.changes ?? {};
  const value = (key: "name" | "address" | "phone" | "whatsapp" | "opening_hours") => (key in waiting ? waiting[key] : w[key]) ?? "";
  const services = waiting.services ?? SERVICE_LABELS.map(([key]) => key).filter((key) => w[key]);
  const body = `
    <div class="auth-page">
      ${backLink(`/workshops/${w.id}`)}
      ${pageHeading("Usulkan perubahan", w.name)}
      <a class="pin-link" href="/workshops/${esc(w.id)}/usul/lokasi" ${BOOST}>Pin di peta salah? Geser pin</a>
      ${pending ? notice("Usulanmu sebelumnya masih menunggu diperiksa. Kalau kamu kirim lagi, yang baru menggantikannya.", "success") : ""}
      <form hx-post="/api/workshops/${esc(w.id)}/changes" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]" class="card form-card">
        ${field("name", "Nama bengkel", value("name"), { required: true, autocomplete: "off" })}
        ${field("address", "Alamat", value("address"), { autocomplete: "off" })}
        <div>
          ${field("phone", "Telepon", value("phone"), { type: "tel", placeholder: "08xx", autocomplete: "off" })}
          ${checkbox("phone_is_whatsapp", "Nomor ini juga WhatsApp", sameNumber(value("whatsapp"), value("phone")))}
        </div>
        ${field("opening_hours", "Jam buka", value("opening_hours"), { placeholder: "Contoh: 07.00–21.00 atau 24 jam" })}
        <fieldset class="add-services"><legend>Layanan</legend><div>${SERVICE_LABELS.map(([key, label]) => checkbox(key, label, services.includes(key))).join("")}</div></fieldset>
        <div class="field" id="foto">
          <span class="label">Foto baru <span class="optional">(opsional)</span></span>
          <label class="photo-drop">
            <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" />
            ${CAMERA_ICON}<span><strong>Pilih foto</strong><span>Foto dari seberang jalan supaya mudah dikenali</span></span>
          </label>
          <p id="photo-status" role="status" class="field-hint">${waiting.image_url ? "Foto dari usulan sebelumnya ikut dikirim." : ""}</p>
          <input type="hidden" id="image_url" name="image_url" value="${esc(waiting.image_url ?? "")}" />
        </div>
        <div class="field">
          <label class="label" for="note">Catatan untuk admin <span class="optional">(opsional)</span></label>
          <textarea id="note" name="note" class="textarea" rows="3" maxlength="500">${esc(pending?.note ?? "")}</textarea>
        </div>
        <p class="field-hint">Hanya yang kamu ubah yang dikirim. Admin memeriksanya sebelum tampil.</p>
        ${button("Kirim usulan", { type: "submit", className: "full-width" })}
      </form>
    </div>`;
  return layout({ title: "Usulkan perubahan", active: "detail", admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** "Lokasi pin salah" (F5): the published pin stays on the map, the new one is dragged from it. */
export function pinChangePage(w: Workshop, pending: { point: Point; note: string | null } | null, session: PageSession): string {
  const at = pending?.point ?? { lat: w.lat, lon: w.lon };
  const body = `
    <div class="auth-page">
      ${backLink(`/workshops/${w.id}`)}
      ${pageHeading("Lokasi pin salah", w.name)}
      ${pending ? notice("Usulan lokasimu sebelumnya masih menunggu diperiksa. Kalau kamu kirim lagi, yang baru menggantikannya.", "success") : ""}
      <form hx-post="/api/workshops/${esc(w.id)}/changes" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]" class="card form-card">
        <input type="hidden" name="kind" value="location" />
        <div>
          <p class="field-hint">Geser pin atau ketuk peta di posisi bengkel yang benar.</p>
          <div class="review-map" data-map="picker" data-pin="ban-pin" data-zoom="17" data-draggable data-lat="${at.lat}" data-lon="${at.lon}" data-old-lat="${w.lat}" data-old-lon="${w.lon}" role="region" aria-label="Peta posisi bengkel"></div>
          <p id="pin-moved" class="pin-moved" aria-live="polite"></p>
          <p id="pick-note" class="field-hint"></p>
        </div>
        <div class="pin-coords">
          ${field("lat", "Latitude", String(at.lat), { autocomplete: "off" })}
          ${field("lon", "Longitude", String(at.lon), { autocomplete: "off" })}
        </div>
        <div class="field">
          <label class="label" for="note">Catatan untuk admin <span class="optional">(opsional)</span></label>
          <textarea id="note" name="note" class="textarea" rows="3" maxlength="500">${esc(pending?.note ?? "")}</textarea>
        </div>
        <p class="field-hint">Admin memeriksanya sebelum pin dipindah.</p>
        ${button("Kirim usulan", { type: "submit", className: "full-width" })}
      </form>
    </div>`;
  return layout({ title: "Lokasi pin salah", active: "detail", admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** The shell of both reports (F5): one question, a note, one button. No button when there is nothing to pick. */
function reportPage(w: Workshop, title: string, kind: "closed" | "duplicate", question: string, pending: { note: string | null } | null, session: PageSession, canSend = true): string {
  const body = `
    <div class="auth-page">
      ${backLink(`/workshops/${w.id}`)}
      ${pageHeading(title, w.name)}
      ${pending ? notice("Laporanmu sebelumnya masih menunggu diperiksa. Kalau kamu kirim lagi, yang baru menggantikannya.", "success") : ""}
      <form hx-post="/api/workshops/${esc(w.id)}/changes" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]" class="card form-card">
        <input type="hidden" name="kind" value="${kind}" />
        ${question}
        ${canSend ? `<div class="field">
          <label class="label" for="note">Catatan untuk admin <span class="optional">(opsional)</span></label>
          <textarea id="note" name="note" class="textarea" rows="3" maxlength="500">${esc(pending?.note ?? "")}</textarea>
        </div>
        <p class="field-hint">Bengkel tetap tayang sampai admin memeriksanya.</p>
        ${button("Kirim laporan", { type: "submit", className: "full-width" })}` : ""}
      </form>
    </div>`;
  return layout({ title, active: "detail", admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col" }, body);
}

const choice = (name: string, value: string, label: string, checked: boolean) =>
  `<label class="service-option"><input type="radio" class="radio" name="${name}" value="${esc(value)}" required${checked ? " checked" : ""} /><span>${label}</span></label>`;

export function closedReportPage(w: Workshop, pending: { state?: ClosedState; note: string | null } | null, session: PageSession): string {
  const options = Object.entries(CLOSED_STATES).map(([value, label]) => choice("state", value, label, pending?.state === value)).join("");
  return reportPage(w, "Bengkel sudah tutup", "closed", `<fieldset class="report-choices"><legend>Bagaimana keadaannya?</legend>${options}</fieldset>`, pending, session);
}

export function duplicateReportPage(w: Workshop, twins: Array<{ id: string; name: string; meters: number }>, pending: { other_id?: string; note: string | null } | null, session: PageSession): string {
  const options = twins.map((twin) => choice("other_id", twin.id, `${esc(twin.name)} <span class="optional">${Math.round(twin.meters)} m</span>`, pending?.other_id === twin.id)).join("");
  const question = twins.length
    ? `<fieldset class="report-choices"><legend>Sama dengan bengkel yang mana?</legend>${options}</fieldset>`
    : `<p>Tidak ada bengkel lain yang tayang dalam ${TWIN_METERS} m, jadi tidak ada yang bisa dipilih.</p>`;
  return reportPage(w, "Ini data ganda", "duplicate", question, pending, session, twins.length > 0);
}

/** A workshop an admin marked closed (410): say so, and offer the closest ones that are open. */
export function closedWorkshopPage(name: string, nearby: Array<{ id: string; name: string; distance_m?: number }>, session: PageSession): string {
  const rows = nearby.map((w) => `<li><a href="/workshops/${esc(w.id)}" ${BOOST}><span class="kiriman-name">${esc(w.name)}</span><span class="status">${w.distance_m ?? 0} m</span></a></li>`).join("");
  const body = `
    <div class="auth-page">
      ${backLink()}
      ${pageHeading("Bengkel ini sudah tutup", name)}
      ${rows ? `<section class="kiriman" aria-labelledby="nearby-title"><h2 id="nearby-title">Bengkel lain di dekatnya</h2><ul>${rows}</ul></section>` : ""}
      <p><a class="pin-link" href="/" ${BOOST}>Cari di peta</a></p>
    </div>`;
  return layout({ title: "Bengkel sudah tutup", active: "detail", admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** What /daftar found; `null` means nothing was asked yet (no word, point or filter). */
export type ListResult = { rows: Workshop[]; more: boolean } | "failed" | null;

/** ui.js replaces these with "N bengkel dalam …" once it can measure distances. */
function listSummary(result: ListResult): string {
  if (result === "failed") return "Daftar tidak bisa dimuat. Periksa koneksi, lalu coba lagi.";
  if (!result) return "Cari kota atau nama bengkel, atau aktifkan lokasi untuk melihat yang terdekat.";
  if (!result.rows.length) return "Belum ada yang cocok.";
  return result.more ? `Menampilkan ${result.rows.length} pertama. Persempit pencarian.` : `${result.rows.length} bengkel cocok.`;
}

function listRow(w: Workshop, near: boolean): string {
  const where = [w.address, w.city].filter(filled).join(", ");
  const photo = storedPhoto(w.image_url);
  // The distance post is filled in by ui.js: only the browser knows the exact position.
  return `<li data-lat="${w.lat}" data-lon="${w.lon}"><a href="/workshops/${esc(w.id)}" ${BOOST}>${near ? '<span class="patok"></span>' : ""}<span class="daftar-text"><span class="daftar-name">${esc(w.name)}</span>${where ? `<span class="daftar-where">${esc(where)}</span>` : ""}</span>${photo ? `<img src="${esc(photo)}" alt="" width="80" height="72" loading="lazy" decoding="async" />` : CHEVRON_ICON}</a></li>`;
}

/** The part of /daftar that typing, filters and location replace. */
export function daftarResults(list: ListFilter, result: ListResult, ads = false): string {
  const open = (flags = "") => `<div class="daftar-list"${flags} data-summary="${esc(listSummary(result))}">`;
  if (result === "failed") return `${open()}</div>`;
  if (!result) {
    return `${open()}<div class="daftar-start"><button type="button" class="btn locate-cta" data-variant="primary" data-action="locate">${LOCATE_ICON}Cari di sekitar saya</button>${cityChips()}</div></div>`;
  }
  const { rows, more } = result;
  const q = list.q ?? "";
  const why = list.phone || list.hours
    ? "Tidak ada yang cocok dengan filter ini. Matikan filter untuk melihat yang lain."
    : q ? `Tidak ada bengkel yang cocok dengan “${esc(q)}”.` : "Belum ada bengkel tercatat.";
  return `${open(`${list.near ? " data-near" : ""}${more ? " data-more" : ""}`)}
    ${rows.length ? `<ul class="daftar-rows">${rows.map((w, i) => listRow(w, !!list.near) + (ads && i === 5 ? adSlot("li") : "")).join("")}</ul>` : `<div class="list-empty"><h2>Belum tercatat</h2><p>${why}</p></div>`}
    ${q ? `<div class="daftar-place"><button type="button" class="suggest-row" data-action="search-place">${PIN_ICON}<span>Cari “${esc(q)}” sebagai alamat atau kota</span></button><p id="suggest-note" class="suggest-note" role="status"></p></div>` : ""}
    <div class="daftar-end"><span>Ada yang belum tercatat?</span><a class="btn" data-variant="outline" href="/submit${q && !rows.length ? `?name=${encodeURIComponent(q)}` : ""}" ${BOOST}>Tambah bengkel</a></div>
    ${list.near && rows.length ? `<p class="daftar-note">Jarak garis lurus.</p>` : ""}
  </div>`;
}

export function daftarPage(list: ListFilter, result: ListResult, session: PageSession, ads = false): string {
  const q = list.q ?? "";
  const on = [list.phone && "telepon", list.hours && "jam"].filter((v): v is string => !!v);
  // Without JavaScript each chip submits the set of filters with itself switched over.
  const chip = (name: string, label: string) =>
    `<button type="submit" class="chip" name="saring" value="${(on.includes(name) ? on.filter((f) => f !== name) : [...on, name]).join(",")}" aria-pressed="${on.includes(name)}" data-filter="${name}">${label}</button>`;
  const retry = new URLSearchParams({ ...(q && { q }), ...(on.length && { saring: on.join(",") }) }).toString();
  const body = `
    <div class="daftar" id="daftar">
      <div class="daftar-head">
        <h1>Daftar bengkel</h1>
        <p id="daftar-summary" role="status">${esc(listSummary(result))}</p>
        <a id="list-retry" class="btn" data-variant="outline" data-action="list-retry" href="/daftar${retry ? `?${esc(retry)}` : ""}"${result === "failed" ? "" : " hidden"}>Coba lagi</a>
        <p id="location-status" role="status" aria-live="polite"></p>
        <button type="button" id="where-retry" class="where-retry" data-action="locate" hidden>${LOCATE_ICON}<span id="where-retry-label"></span></button>
        <button type="button" id="near-me" class="where-retry" data-action="locate" hidden>${LOCATE_ICON}Cari di sekitar saya</button>
      </div>
      <span class="daftar-mark" aria-hidden="true"></span>
      <form id="daftar-search" class="daftar-search" method="get" action="/daftar" role="search">
        <div class="search-box">
          ${SEARCH_ICON}
          <input id="daftar-q" name="q" type="search" class="input" aria-label="Cari nama bengkel, alamat, atau kota" placeholder="Nama, alamat, atau kota" value="${esc(q)}" maxlength="100" autocomplete="off" enterkeyhint="search" />
          <button type="button" id="daftar-clear" class="search-clear" data-action="search-clear" aria-label="Hapus pencarian"${q ? "" : " hidden"}>${CLEAR_ICON}</button>
        </div>
        ${on.length ? `<input type="hidden" name="saring" value="${on.join(",")}" />` : ""}
      </form>
      <form class="daftar-filters" method="get" action="/daftar"${result ? "" : " hidden"}>
        ${q ? `<input type="hidden" name="q" value="${esc(q)}" />` : ""}
        ${chip("telepon", "Bisa ditelepon")}${chip("jam", "Ada jam buka")}
      </form>
      <div id="daftar-results">${daftarResults(list, result, ads)}</div>
      <a class="fab" href="/submit" aria-label="Tambah bengkel" ${BOOST}>${PLUS_ICON}Tambah</a>
    </div>`;
  return layout({ title: "Daftar bengkel", active: "daftar", admin: session.admin, user: session.email ?? undefined, canonical: `${SITE_URL}/daftar`, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** Signed-in contributors only. `submissions` is null when they could not be read. */
export function profilPage(
  user: { email: string; full_name: string | null; username: string | null }, isAdmin: boolean,
  submissions: OwnSubmissionRow[] | null = [], justSent = false,
  suggestions: OwnChange[] | null = [], justSuggested = false,
): string {
  const name = user.full_name?.trim() || user.username?.trim() || "";
  const row = (w: OwnSubmissionRow) => {
    const [tone, label] = w.verified ? [" is-live", "Sudah tayang"] : w.status === "rejected" ? [" is-off", "Ditolak"] : w.status === "closed" ? [" is-off", "Sudah tutup"] : w.verified_at ? [" is-off", "Tidak tayang"] : ["", "Sedang ditinjau"];
    const inside = `<span class="kiriman-name">${esc(w.name)}</span><span class="status${tone}">${label}</span>`;
    // Only a published workshop has a public page, so only its row is a link.
    return w.verified ? `<li><a href="/workshops/${esc(w.id)}" ${BOOST}>${inside}</a></li>` : `<li><div>${inside}</div></li>`;
  };
  const DECISIONS: Record<string, [string, string]> = {
    pending: ["", "Sedang ditinjau"], applied: [" is-live", "Diterapkan"],
    partially_applied: [" is-live", "Diterapkan sebagian"], rejected: [" is-off", "Ditolak"],
  };
  const suggestion = (change: OwnChange) => {
    const [tone, label] = DECISIONS[change.status] ?? DECISIONS.pending!;
    const reason = change.status === "rejected" && change.decision_note ? `<span class="kiriman-reason">Alasan: ${esc(change.decision_note)}</span>` : "";
    const inside = `<span class="kiriman-name">${esc(change.name)}<small>${REQUEST_TITLES[change.kind as keyof typeof REQUEST_TITLES] ?? REQUEST_TITLES.update}</small></span><span class="status${tone}">${label}</span>${reason}`;
    return change.verified ? `<li><a href="/workshops/${esc(change.workshop_id)}" ${BOOST}>${inside}</a></li>` : `<li><div>${inside}</div></li>`;
  };
  // One list, newest first: added workshops and suggested changes.
  const rows = [
    ...(submissions ?? []).map((w) => [w.created_at ?? "", row(w)] as const),
    ...(suggestions ?? []).map((change) => [change.created_at, suggestion(change)] as const),
  ].sort(([a], [b]) => b.localeCompare(a)).map(([, html]) => html).join("");
  const failed = submissions === null || suggestions === null;
  const mine = (rows ? `<ul>${rows}</ul>` : failed ? "" : "<p>Belum ada kiriman. Bengkel yang kamu tambahkan muncul di sini.</p>")
    + (failed ? "<p>Kiriman belum bisa dimuat. Coba muat ulang halaman.</p>" : "");
  const chevron = `<span class="profil-next" aria-hidden="true">›</span>`;
  const body = `
    <div class="profil-page">
      <header class="profil-head">
        <span class="avatar" aria-hidden="true">${esc([...(name || user.email)][0]!.toUpperCase())}</span>
        <div><h1>${esc(name || "Profil")}</h1><p>${esc(user.email)}</p></div>
      </header>
      ${justSent ? notice("Terima kasih. Admin akan memeriksa sebelum tampil di peta.", "success") : ""}
      ${justSuggested ? notice("Terima kasih. Usulanmu akan diperiksa admin.", "success") : ""}
      <section class="kiriman" aria-labelledby="kiriman-title"><h2 id="kiriman-title">Kiriman saya</h2>${mine}</section>
      <ul class="profil-menu">
        <li><a href="/submit" ${BOOST}>${ADD_ICON}Tambah bengkel${chevron}</a></li>
        <li class="profil-app">${DOWNLOAD_ICON}<span><strong>Aplikasi Android</strong>Unduh ke HP kamu</span>${playBadge()}</li>
        ${isAdmin ? `<li><a href="/admin" ${BOOST}>${SHIELD_ICON}Halaman admin${chevron}</a></li>` : ""}
        <li><a href="/api/auth/logout" hx-boost="false">${LOGOUT_ICON}Keluar</a></li>
      </ul>
    </div>`;
  return layout({ title: "Profil", active: "profil", admin: isAdmin, user: user.email, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** Cached by the service worker, so it loads no CDN script and reads no session. */
export function offlinePage(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="robots" content="noindex" />
  <title>Tidak ada koneksi · TambalBan</title>
  <style>@layer theme, base, legacy, components, utilities;</style>
  <link rel="stylesheet" href="/vendor/basecoat/1.0.2/basecoat.cdn.min.css" />
  <link rel="stylesheet" href="/tailwind.css" />
</head>
<body class="font-barlow">
  <main class="offline-page">
    <img src="/icon.svg" width="72" height="72" alt="" />
    <h1>Tidak ada koneksi</h1>
    <p>Periksa koneksi internet, lalu coba lagi.</p>
    <a class="btn" data-variant="primary" href="">Coba lagi</a>
    <p class="site-version">${esc(VERSION_LABEL)}</p>
  </main>
</body>
</html>`;
}

export function adminLoginPage(error?: string, shared = true): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="mx-auto max-w-sm">
      ${backLink()}
      <h1 class="font-disp tracking-tight mb-1 text-xl font-semibold">Login admin</h1>
      <p class="mb-6 text-sm text-brand-textSecondary">Hanya untuk peninjau data.</p>
      ${err}
      ${shared ? `<form hx-post="/api/admin/login" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="space-y-4 rounded-xl border border-brand-divider bg-white p-6">
        ${field("password", "Password", "", { type: "password", required: true })}
        <button class="w-full rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk</button>
      </form>` : ""}
      <p><a class="pin-link" href="/login?next=/admin">Masuk dengan akun admin</a></p>
    </div>`;
  return layout({ title: "Login admin", active: "admin-login", admin: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function adminUsersPage(users: AdminUser[], total: number, query: { search?: string }): string {
  const rows = users.length
    ? users
        .map(
          (u) => `<tr class="border-b border-brand-divider last:border-0">
    <td class="px-3 py-2 align-top">
      <div class="font-medium text-brand-onSurface">${esc(u.email ?? "—")}</div>
      <div class="font-plexmono text-xs text-brand-textSecondary">${esc(u.id)}</div>
    </td>
    <td class="px-3 py-2 align-top text-sm text-brand-onSurfaceVariant font-plexmono">${esc(u.phone ?? "—")}</td>
    <td class="px-3 py-2 align-top text-sm text-brand-onSurfaceVariant font-plexmono">${fmtDate(u.created_at)}</td>
    <td class="px-3 py-2 align-top text-sm text-brand-onSurfaceVariant font-plexmono">${u.last_sign_in_at ? fmtDate(u.last_sign_in_at) : "—"}</td>
  </tr>`,
        )
        .join("")
    : `<tr><td colspan="4" class="px-3 py-8 text-center text-sm text-brand-textSecondary">Tidak ada pengguna yang cocok.</td></tr>`;
  const body = `
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h1 class="font-disp tracking-tight text-lg font-semibold text-brand-onSurface">Pengguna (${total})</h1>
        <a href="/admin/users" class="back-link">Muat ulang</a>
      </div>
      <form method="get" action="/admin/users" class="flex flex-wrap items-center gap-2">
        <input name="search" type="search" value="${esc(query.search ?? "")}" placeholder="Cari email / telepon…" aria-label="Cari email atau telepon pengguna"
          class="w-full rounded-lg border border-brand-borderStrong px-3 py-2 text-base md:text-sm sm:w-64" />
        <button class="rounded-lg bg-brand-onSurface px-4 py-2 text-sm font-medium text-white hover:bg-brand-onSurfaceVariant">Cari</button>
      </form>
      <div class="overflow-x-auto rounded-xl border border-brand-divider bg-white">
        <table class="w-full text-left">
          <thead>
            <tr class="border-b border-brand-divider text-xs uppercase tracking-wide text-brand-textSecondary">
              <th class="font-disp px-3 py-2">Email</th>
              <th class="font-disp px-3 py-2">Telepon</th>
              <th class="font-disp px-3 py-2">Dibuat</th>
              <th class="font-disp px-3 py-2">Masuk terakhir</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${total > users.length ? `<p class="text-xs text-brand-textSecondary">Menampilkan ${users.length} dari ${total} pengguna.</p>` : ""}
    </div>`;
  return layout({ title: "Pengguna", active: "users", admin: true, adminShell: {}, bodyClass: "flex min-h-screen flex-col" }, body);
}

export function adminReviewsPage(
  reviews: Review[],
  emails: Map<string, string>,
  query: { rating?: number },
): string {
  const ratingOptions = [1, 2, 3, 4, 5]
    .map(
      (r) =>
        `<option value="${r}" ${query.rating === r ? "selected" : ""}>${r} bintang${r > 1 ? "s" : ""}</option>`,
    )
    .join("");
  const rows = reviews.length
    ? reviews
        .map((rv) => {
          const email = rv.user_id ? emails.get(rv.user_id) : undefined;
          const stars = "★".repeat(rv.rating) + "☆".repeat(5 - rv.rating);
          return `<li class="rounded-xl border border-brand-divider bg-white p-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-brand-ratingStar">${stars}</span>
          <span class="font-plexmono text-xs text-brand-textSecondary">${fmtDate(rv.created_at)}</span>
        </div>
        ${rv.comment ? `<p class="mt-1 text-sm text-brand-onSurface">${esc(rv.comment)}</p>` : '<p class="mt-1 text-sm italic text-brand-textSecondary">Tanpa komentar</p>'}
        <p class="mt-2 text-xs text-brand-textSecondary">
          <span class="font-medium text-brand-onSurface">${esc(rv.tambal_ban?.name ?? "Bengkel dihapus")}</span>
          · ${email ? esc(email) : rv.user_id ? "pengguna (email tak terdaftar)" : "pengguna dihapus"}
        </p>
      </div>
    </div>
  </li>`;
        })
        .join("")
    : `<li class="rounded-xl border border-brand-divider bg-white p-8 text-center text-sm text-brand-textSecondary">Belum ada ulasan yang cocok.</li>`;
  const body = `
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h1 class="font-disp tracking-tight text-lg font-semibold text-brand-onSurface">Ulasan (${reviews.length} baris termuat)</h1>
        <a href="/admin/reviews" class="back-link">Muat ulang</a>
      </div>
      <form method="get" action="/admin/reviews" class="flex flex-wrap items-center gap-2">
        <select name="rating" aria-label="Filter rating" onchange="this.form.submit()"
          class="rounded-lg border border-brand-borderStrong px-2 py-1.5 text-base md:text-sm">
          <option value="">Semua rating</option>
          ${ratingOptions}
        </select>
      </form>
      <ul class="space-y-3">${rows}</ul>
    </div>`;
  return layout({ title: "Ulasan", active: "reviews", admin: true, adminShell: {}, bodyClass: "flex min-h-screen flex-col" }, body);
}
