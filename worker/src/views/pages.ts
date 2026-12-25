import { esc, layout, errorToast, field, checkbox } from "./layout";
import { BOOST, backLink, button, card, pageHeading, playBadge } from "./components";
import { SITE_URL } from "../lib/site";
import { VERSION_LABEL } from "../lib/version";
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

const CLIENT_ESC = `function esc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}`;

const MAP_JS = `
${CLIENT_ESC}
const svcLabel={'motorcycle_tyres':'Ban motor','car_tyres':'Ban mobil','truck_tyres':'Ban truk','tubeless_repair':'Tambal tubeless','vulcanizer':'Vulkanisir','balancing':'Balancing','spooring':'Spooring','roadside_service':'Servis panggilan'};
function popup(w){
  const h=['<div class="min-w-60 max-w-72 text-sm">'];
  h.push('<div class="mb-1 text-base font-semibold text-brand-onSurface">'+esc(w.name)+'</div>');
  const loc=[w.address,w.district,w.city,w.province].filter(Boolean);
  if(loc.length) h.push('<div class="text-brand-onSurfaceVariant">'+esc(loc.join(', '))+'</div>');
  if(w.opening_hours) h.push('<div class="mt-1 text-brand-textSecondary">Jam: '+esc(w.opening_hours)+'</div>');
  const svc=Object.keys(svcLabel).filter(k=>w[k]).map(k=>svcLabel[k]);
  if(svc.length) h.push('<div class="mt-2 flex flex-wrap gap-1">'+svc.map(s=>'<span class="rounded-full bg-brand-surfaceContainerLow px-2 py-0.5 text-xs font-medium text-brand-onSurfaceVariant">'+esc(s)+'</span>').join('')+'</div>');
  h.push('<div class="mt-2 flex flex-wrap gap-2">');
  if(w.whatsapp) h.push('<a class="rounded-lg bg-brand-primary px-3 py-1.5 text-center font-medium text-white hover:bg-brand-primaryHover" href="https://wa.me/'+esc(w.whatsapp.replace(/[^0-9]/g,''))+'">WhatsApp</a>');
  if(w.phone) h.push('<a class="rounded-lg border border-brand-divider px-3 py-1.5 text-center font-medium text-brand-onSurface hover:bg-brand-surface" href="tel:'+esc(w.phone)+'">Telepon</a>');
  if(w.website) h.push('<a class="rounded-lg border border-brand-divider px-3 py-1.5 text-center font-medium text-brand-onSurface hover:bg-brand-surface" target="_blank" rel="noopener" href="'+esc(w.website)+'">Website</a>');
  h.push('</div>');
  h.push('</div>');
  return h.join('');
}
function rowHtml(w){
  const city=esc(w.city||'');
  const tel=w.phone? '<a class="font-medium text-brand-primary underline" href="tel:'+esc(w.phone)+'">Telepon</a>':'';
  return '<li role="button" tabindex="0" onclick="focusMarker(\\''+esc(w.id)+'\\')" onkeydown="if(event.key===\\'Enter\\'||event.key===\\' \\'){event.preventDefault();focusMarker(\\''+esc(w.id)+'\\')}" class="cursor-pointer rounded-lg border border-brand-divider bg-white px-3 py-2 hover:border-brand-primary hover:shadow-sm">'
    +'<div class="flex items-center justify-between gap-3">'
    +'<div class="min-w-0">'
    +'<div class="truncate font-medium text-brand-onSurface">'+esc(w.name)+'</div>'
    +(city?'<div class="truncate text-sm text-brand-textSecondary">'+city+'</div>':'')
    +'</div>'
    +'<div class="flex shrink-0 items-center gap-3 text-sm">'
    +tel
    +'</div></div></li>';
}
const map=L.map('map').setView([-2.5,118],5);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
const layer=L.layerGroup().addTo(map);
const markers=new Map();
let deb;
async function load(){
  const b=map.getBounds();
  const p=new URLSearchParams({minLat:b.getSouth().toFixed(4),maxLat:b.getNorth().toFixed(4),minLng:b.getWest().toFixed(4),maxLng:b.getEast().toFixed(4)});
  const q=document.getElementById('q')?.value;
  if(q) p.set('search',q);
  const count=document.getElementById('count');
  const hint=document.getElementById('map-hint');
  const list=document.getElementById('results-list');
  try{
    const rows=await (await fetch('/api/workshops?'+p)).json();
    layer.clearLayers();
    markers.clear();
    for(const w of rows) markers.set(w.id,L.marker([w.lat,w.lon]).addTo(layer).bindPopup(popup(w)));
    count.textContent=rows.length+' bengkel di layar';
    hint.textContent=rows.length?'':'Belum ada bengkel di area ini. Geser peta atau cari nama/kota.';
    list.innerHTML=rows.map(rowHtml).join('');
  }catch(e){
    count.textContent='Gagal memuat data';
    hint.textContent='Geser peta atau coba lagi untuk memuat ulang.';
    list.innerHTML='';
  }
}
function focusMarker(id){
  const m=markers.get(id);
  if(m){ map.setView(m.getLatLng(),15); m.openPopup(); }
}
function requestLoad(){clearTimeout(deb);deb=setTimeout(load,350);}
map.on('moveend',requestLoad);
document.addEventListener('DOMContentLoaded',load);
`;

const SUBMIT_MAP_JS = `
${CLIENT_ESC}
const map=L.map('pick').setView([-6.2,106.8],11);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
let marker;
function inIndonesia(lat,lon){return lat>=-11&&lat<=6&&lon>=95&&lon<=141;}
map.on('click',function(e){
  const lat=e.latlng.lat, lon=e.latlng.lng;
  if(!inIndonesia(lat,lon)){
    document.getElementById('pick-note').textContent='Titik di luar Indonesia. Pilih lokasi di dalam wilayah Indonesia.';
    return;
  }
  if(marker) map.removeLayer(marker);
  marker=L.marker([lat,lon]).addTo(map);
  document.getElementById('lat').value=lat.toFixed(6);
  document.getElementById('lon').value=lon.toFixed(6);
  document.getElementById('pick-note').textContent='Titik dipilih: '+lat.toFixed(5)+', '+lon.toFixed(5);
});
function syncPinFromInputs(){
  const lat=parseFloat(document.getElementById('lat').value), lon=parseFloat(document.getElementById('lon').value);
  if(isNaN(lat)||isNaN(lon)) return;
  if(!inIndonesia(lat,lon)){
    document.getElementById('pick-note').textContent='Koordinat di luar Indonesia.';
    return;
  }
  if(marker) map.removeLayer(marker);
  marker=L.marker([lat,lon]).addTo(map);
  map.setView([lat,lon],15);
  document.getElementById('pick-note').textContent='Titik dipilih: '+lat.toFixed(5)+', '+lon.toFixed(5)+' (manual)';
}
async function geocode(){
  const q=document.getElementById('addr').value.trim();
  if(q.length<3) return;
  const p=new URLSearchParams({q});
  document.getElementById('geocode-msg').textContent='Mencari…';
  try{
    const rows=await (await fetch('/api/geocode?'+p)).json();
    if(!rows.length){document.getElementById('geocode-msg').textContent='Tidak ditemukan.';return;}
    const r=rows[0];
    if(!inIndonesia(r.lat,r.lon)){
      document.getElementById('geocode-msg').textContent='Hasil di luar Indonesia. Coba kata kunci yang lebih spesifik.';
      return;
    }
    if(marker) map.removeLayer(marker);
    marker=L.marker([r.lat,r.lon]).addTo(map);
    map.setView([r.lat,r.lon],16);
    document.getElementById('lat').value=r.lat;
    document.getElementById('lon').value=r.lon;
    document.getElementById('pick-note').textContent='Titik dipilih: '+r.lat+', '+r.lon+' — '+esc(r.display_name||'');
    if(!document.getElementById('address').value) document.getElementById('address').value=r.display_name||'';
  }catch(e){document.getElementById('geocode-msg').textContent='Gagal mencari.';}
}
function useMyLocation(){
  const msg=document.getElementById('geocode-msg');
  if(!navigator.geolocation){ msg.textContent='Lokasi tidak tersedia di peramban ini.'; return; }
  msg.textContent='Mencari lokasi…';
  navigator.geolocation.getCurrentPosition(
    function(pos){
      const lat=pos.coords.latitude, lon=pos.coords.longitude;
      if(!inIndonesia(lat,lon)){
        msg.textContent='Lokasi Anda di luar Indonesia. Silakan cari alamat atau klik peta.';
        return;
      }
      if(marker) map.removeLayer(marker);
      marker=L.marker([lat,lon]).addTo(map);
      map.setView([lat,lon],15);
      document.getElementById('lat').value=lat;
      document.getElementById('lon').value=lon;
      document.getElementById('pick-note').textContent='Titik dipilih: '+lat.toFixed(5)+', '+lon.toFixed(5)+' (lokasi Anda)';
      msg.textContent='';
    },
    function(){ msg.textContent='Tidak bisa dapatkan lokasi. Izinkan akses lokasi, lalu coba lagi.'; }
  );
}
document.addEventListener('DOMContentLoaded',function(){loadCached();});
function loadCached(){
  const lat=document.getElementById('lat').value, lon=document.getElementById('lon').value;
  if(lat&&lon&&!marker){marker=L.marker([lat,lon]).addTo(map);map.setView([lat,lon],15);}
}
async function uploadPhoto(input){
  const file=input.files[0];if(!file)return;
  const status=document.getElementById('photo-status');
  status.textContent='Mengupload…';status.className='mt-1 text-xs text-brand-textSecondary';
  const fd=new FormData();fd.append('file',file);
  try{
    const res=await fetch('/api/upload',{method:'POST',body:fd});
    const data=await res.json();
    if(data.url){document.getElementById('image_url').value=data.url;status.textContent='Foto terupload ✓';status.className='mt-1 text-xs text-brand-primary';}
    else{status.textContent=data.error||'Gagal upload.';status.className='mt-1 text-xs text-brand-error';input.value='';}
  }catch(e){status.textContent='Gagal upload.';status.className='mt-1 text-xs text-brand-error';input.value='';}
}
`;

export function homePage(session: { email: string | null; admin: boolean } = { email: null, admin: false }, flash = ""): string {
  const body = `
    <div class="discovery">
      ${flash}
      <div class="papan">
      <div class="discovery-heading">${pageHeading("Ban bocor?", "Cari tambal ban terdekat, lalu telepon atau datangi.")}</div>
      <form id="discovery-search" role="search" class="search-toolbar">
        ${button("Cari di sekitar saya", { action: "locate", className: "locate-cta" })}
        <div class="search-field"><label for="q">Nama, alamat, atau kota</label><input id="q" name="search" type="search" class="input" placeholder="Contoh: Abadi Ban, Surabaya" aria-describedby="search-help" /></div>
        ${button("Cari", { type: "submit", variant: "outline" })}
        <a class="btn results-jump" data-variant="ghost" href="#results-panel">Lihat daftar</a>
      </form>
      <p id="search-help" class="toolbar-hint">Hasil mengikuti area peta. Geser atau perbesar untuk mencari di wilayah lain.</p>
      </div>
      <p id="location-status" role="status" aria-live="polite"></p>
      <div class="discovery-grid">
        <section class="map-panel" aria-label="Peta lokasi bengkel">
          <a class="skip-map" href="#results-panel" hx-boost="false">Lewati peta, ke daftar bengkel</a>
          <div id="map" data-map="discovery" role="region" aria-label="Peta bengkel terverifikasi"></div>
          <div class="map-caption"><span class="map-key"><i aria-hidden="true"></i>Lokasi bengkel</span><span>Data terverifikasi & OpenStreetMap</span></div>
        </section>
        ${card(`<header class="results-heading"><h2 id="results-title">Bengkel di area peta</h2><p id="count" role="status" aria-live="polite">Memuat bengkel…</p></header>
          <div id="map-status" aria-busy="true"><p id="map-hint" role="status" aria-live="polite">Memuat lokasi bengkel…</p><button id="retry-map" type="button" class="btn" data-variant="outline" data-action="retry-map" hidden>Coba lagi</button></div>
          <ul id="results-list" aria-label="Daftar bengkel yang tampil di peta"></ul>
          <p class="results-footnote">Jam buka dan layanan dapat berubah. Konfirmasi dulu ke bengkel.</p>`, "results-panel", "results-panel")}
      </div>
      <div class="contribution-note"><p>Ada bengkel yang belum tercatat?</p><a class="btn" data-variant="primary" href="/submit">Tambah lokasi bengkel</a></div>
      <noscript><p class="alert">Peta memerlukan JavaScript. Aktifkan JavaScript untuk mencari lokasi bengkel.</p></noscript>
    </div>`;
  return layout({ title: "Peta", active: "home", maps: true, bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function workshopDetailPage(
  w: Workshop | null,
  session: { email: string | null; admin: boolean } = { email: null, admin: false },
): string {
  if (!w) {
    return layout(
      { title: "Bengkel tidak ditemukan", active: "", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined },
      `<div class="auth-page">${backLink()}</div><div class="mx-auto max-w-md rounded-xl border border-brand-divider bg-white p-8 text-center"><h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Bengkel tidak ditemukan</h1><p class="mb-6 text-sm text-brand-textSecondary">Data tidak tersedia atau belum terverifikasi.</p><a href="/" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Kembali ke peta</a></div>`,
    );
  }

  const svc = SERVICE_LABELS.filter(([k]) => w[k]).map(([, label]) => label);
  const rows: Array<[string, string | null]> = [
    ["Alamat", w.address],
    ["Kota", w.city],
    ["Kecamatan", w.district],
    ["Provinsi", w.province],
    ["Jam buka", w.opening_hours],
    ["Telepon", w.phone],
    ["WhatsApp", w.whatsapp],
    ["Website", w.website],
    ["Instagram", w.instagram],
  ];

  const detailRows = rows
    .filter(([, v]) => v)
    .map(
      ([label, v]) =>
        `<div class="flex justify-between gap-4 border-b border-brand-divider py-3 text-base"><dt class="text-brand-textSecondary">${esc(label)}</dt><dd class="font-medium text-brand-onSurface">${esc(v!)}</dd></div>`,
    )
    .join("");

  const body = `
    <div class="detail-page">
    <div class="mx-auto max-w-2xl space-y-6">
      ${backLink()}
      <div class="papan papan-judul">
        <h1 class="font-disp text-4xl font-bold leading-none text-brand-onSurface">${esc(w.name)}</h1>
        <p class="mt-1 flex flex-wrap items-center gap-2 font-semibold">
          ${badge("Terverifikasi", "bg-brand-tertiaryContainer text-brand-onTertiaryContainer")}
          ${w.city ? `<span>${esc(w.city)}</span>` : ""}
          ${w.source === "osm" ? `<span>(OpenStreetMap)</span>` : ""}
        </p>
      </div>

      ${w.image_url ? `<img src="${esc(w.image_url)}" alt="${esc(w.name)}" class="aspect-video w-full papan-data object-cover" />` : ""}

      <dl class="papan-data px-5 py-2">
        ${detailRows}
        ${svc.length ? `<div class="flex justify-between gap-3 border-b border-brand-divider py-3 text-base"><dt class="text-brand-textSecondary">Layanan</dt><dd class="flex flex-wrap justify-end gap-1.5">${svc.map((s) => badge(s, "bg-brand-surfaceContainerLow text-brand-onSurfaceVariant")).join("")}</dd></div>` : ""}
      </dl>
    </div>

    <div class="contact-links aksi action-bar">
      ${w.whatsapp ? `<a class="contact-link utama" href="https://wa.me/${esc(w.whatsapp.replace(/[^0-9]/g, ""))}">WhatsApp</a>` : ""}
      ${w.phone ? `<a class="contact-link utama" href="tel:${esc(w.phone)}">Telepon</a>` : ""}
      ${w.lat !== undefined && w.lon !== undefined ? `<a class="contact-link" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${w.lat},${w.lon}">Buka lokasi</a>` : ""}
    </div>
    </div>`;

  const jsonLd = [
    JSON.stringify({
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      name: w.name,
      url: `${SITE_URL}/workshops/${w.id}`,
      image: w.image_url ?? undefined,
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
    }),
  ];

  return layout({ title: w.name, active: "", admin: session.admin, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col", canonical: `${SITE_URL}/workshops/${w.id}`, jsonLd }, body);
}

/** `next` is only ever "/profil": the routes accept nothing else. */
export function loginPage(error?: string, session: { email: string | null; admin: boolean } = { email: null, admin: false }, next?: "/profil"): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="auth-page">
      ${backLink()}
      ${pageHeading("Masuk", "Akun yang sama berlaku di aplikasi Android maupun web.")}
      ${err}
      <form hx-post="/api/auth/login" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, autocomplete: "current-password" })}
        <button type="button" class="btn" data-variant="ghost" data-action="toggle-password" aria-controls="password" aria-pressed="false">Tampilkan password</button>
        ${next ? `<input type="hidden" name="next" value="${next}" />` : ""}
        ${button("Masuk", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Belum punya akun?
        <a href="/register${next ? `?next=${next}` : ""}" class="font-medium text-brand-primary underline">Daftar</a></p>
    </div>`;
  return layout({ title: "Masuk", active: "login", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function registerPage(error?: string, session: { email: string | null; admin: boolean } = { email: null, admin: false }, next?: "/profil"): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="auth-page">
      ${backLink(next ? `/login?next=${next}` : "/login")}
      ${pageHeading("Daftar akun", "Bantu melengkapi peta tambal ban di sekitar Anda.")}
      ${err}
      <form hx-post="/api/auth/register" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, hint: "Minimal 8 karakter.", autocomplete: "new-password" })}
        ${next ? `<input type="hidden" name="next" value="${next}" />` : ""}
        ${button("Daftar", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Sudah punya akun?
        <a href="/login${next ? `?next=${next}` : ""}" class="font-medium text-brand-primary underline">Masuk</a></p>
    </div>`;
  return layout({ title: "Daftar", active: "register", bodyClass: "flex min-h-screen flex-col", admin: session.admin, user: session.email ?? undefined }, body);
}

export function submitPage(loggedInEmail: string | null, isAdmin = false, error?: string): string {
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
  const body = `
    <div class="mx-auto max-w-2xl">
      ${backLink()}
      <h1 class="font-disp tracking-tight mb-1 text-xl font-semibold">Tambah bengkel</h1>
      <p class="mb-6 text-sm text-brand-textSecondary">Masuk sebagai <span class="font-medium text-brand-onSurface">${esc(loggedInEmail)}</span>. Kiriman jadi <b>terverifikasi</b> setelah ditinjau admin.</p>
      ${err}
      <div class="card form-card">
        <div>
          <label class="mb-1 block text-sm font-medium text-brand-onSurface">1. Titik lokasi di peta</label>
          <div id="pick" data-map="picker" role="region" aria-label="Peta pemilih lokasi" class="h-64 w-full overflow-hidden rounded-xl border border-brand-divider bg-brand-surfaceContainerLow"></div>
          <p id="pick-note" aria-live="polite" class="mt-1 text-xs text-brand-textSecondary">Klik peta untuk menandai lokasi, cari alamat, atau pakai lokasi Anda.</p>
          <button type="button" data-action="locate" class="btn mt-2" data-variant="outline">
            Pakai lokasi saya
          </button>
        </div>
        <div>
          <label for="addr" class="mb-1 block text-sm font-medium text-brand-onSurface">2. Cari alamat</label>
          <div class="flex gap-2">
            <input id="addr" type="text" placeholder="Alamat / nama jalan / kota…"
              class="w-full rounded-lg border border-brand-borderStrong px-3 py-2 text-base md:text-sm" />
            <button type="button" data-action="geocode" class="btn shrink-0" data-variant="outline">Cari</button>
          </div>
          <p id="geocode-msg" aria-live="polite" class="mt-1 text-xs text-brand-textSecondary"></p>
        </div>
        <form hx-post="/api/submissions" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="space-y-4">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="lat" class="mb-1 block text-sm font-medium text-brand-onSurface">Latitude</label>
              <input id="lat" name="lat" type="number" step="any" min="-11" max="6" required
                class="w-full rounded-lg border border-brand-borderStrong px-3 py-2 text-base md:text-sm" />
            </div>
            <div>
              <label for="lon" class="mb-1 block text-sm font-medium text-brand-onSurface">Longitude</label>
              <input id="lon" name="lon" type="number" step="any" min="95" max="141" required
                class="w-full rounded-lg border border-brand-borderStrong px-3 py-2 text-base md:text-sm" />
            </div>
          </div>
          <input type="hidden" id="image_url" name="image_url" />
          <div class="sr-only" aria-hidden="true">
            <label for="hp_company">Nama perusahaan</label>
            <input id="hp_company" name="hp_company" type="text" tabindex="-1" autocomplete="off" />
          </div>
          ${field("name", "Nama bengkel", "", { placeholder: "Tambah Ban Jaya", required: true, autocomplete: "organization" })}
          ${field("address", "Alamat", "", { placeholder: "Jl. Contoh No. 1", autocomplete: "street-address" })}
          <div class="grid gap-4 sm:grid-cols-2">
            ${field("city", "Kota / Kabupaten", "", { autocomplete: "address-level2" })}
            ${field("province", "Provinsi", "", { autocomplete: "address-level1" })}
            ${field("district", "Kecamatan", "")}
            ${field("phone", "No. telepon", "", { type: "tel", autocomplete: "tel" })}
            ${field("whatsapp", "WhatsApp", "", { type: "tel", hint: "Format 08xx (tanpa spasi).", autocomplete: "tel" })}
            ${field("opening_hours", "Jam buka", "", { placeholder: "07:00–21:00 / 24 jam" })}
          </div>
          <div>
            <p class="mb-2 text-sm font-medium text-brand-onSurface">Layanan tersedia</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">${services}</div>
          </div>
          <div>
            <label for="photo" class="mb-1 block text-sm font-medium text-brand-onSurface">Foto bengkel (opsional)</label>
            <input id="photo" type="file" accept="image/jpeg,image/png,image/webp"
              class="w-full text-sm text-brand-onSurfaceVariant file:mr-3 file:rounded-lg file:border-0 file:bg-brand-surfaceContainerLow file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-brand-onSurface hover:file:bg-brand-divider" />
            <p id="photo-status" class="mt-1 text-xs text-brand-textSecondary"></p>
          </div>
          <div class="action-bar">${button("Kirim untuk ditinjau", { type: "submit", className: "full-width" })}</div>
        </form>
      </div>
    </div>`;
  return layout({ title: "Tambah bengkel", active: "submit", admin: isAdmin, user: loggedInEmail ?? undefined, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

type PageSession = { email: string | null; admin: boolean };

/** Minimal list by name, address or area; Tahap 4 adds distance, filters and photos. */
export function daftarPage(query: string, rows: Workshop[], session: PageSession, opts: { more?: boolean; failed?: boolean } = {}): string {
  const row = (w: Workshop) => {
    const where = [w.address, w.city].filter(Boolean).join(", ");
    return `<li><a href="/workshops/${esc(w.id)}" ${BOOST}><span class="list-name">${esc(w.name)}</span>${where ? `<span class="list-where">${esc(where)}</span>` : ""}</a></li>`;
  };
  let results = `<p class="list-hint">Cari kota atau nama bengkel untuk melihat daftarnya.</p>`;
  if (opts.failed) results = `<p class="alert notice-error" role="alert">Daftar tidak bisa dimuat. Tekan Cari untuk mencoba lagi.</p>`;
  else if (query && !rows.length) results = `<div class="list-empty"><h2>Belum tercatat</h2><p>Tidak ada bengkel yang cocok dengan “${esc(query)}”.</p><a class="btn" data-variant="outline" href="/submit" ${BOOST}>Tambah bengkel</a></div>`;
  else if (query) results = `<p role="status">${opts.more ? `Menampilkan ${rows.length} pertama. Persempit pencarian.` : `${rows.length} bengkel cocok.`}</p><ul class="list-rows">${rows.map(row).join("")}</ul>`;
  const body = `
    <div class="list-page">
      <h1>Daftar bengkel</h1>
      <form class="list-search" method="get" action="/daftar" role="search" ${BOOST}>
        <div class="field"><label class="label" for="daftar-q">Nama, alamat, atau kota</label>
          <input id="daftar-q" name="q" type="search" class="input" value="${esc(query)}" placeholder="Contoh: Surabaya" maxlength="100" /></div>
        ${button("Cari", { type: "submit" })}
      </form>
      ${results}
    </div>`;
  return layout({ title: "Daftar bengkel", active: "daftar", admin: session.admin, user: session.email ?? undefined, canonical: `${SITE_URL}/daftar`, bodyClass: "flex min-h-screen flex-col" }, body);
}

/** Signed-in contributors only. "Kiriman saya" arrives with Tahap 5. */
export function profilPage(user: { email: string; full_name: string | null; username: string | null }, isAdmin: boolean): string {
  const name = user.full_name?.trim() || user.username?.trim() || "";
  const body = `
    <div class="profil-page">
      <header class="profil-head">
        <span class="avatar" aria-hidden="true">${esc([...(name || user.email)][0]!.toUpperCase())}</span>
        <div><h1>${esc(name || "Profil")}</h1><p>${esc(user.email)}</p></div>
      </header>
      <ul class="profil-menu">
        <li><a href="/submit" ${BOOST}>Tambah bengkel<span aria-hidden="true">›</span></a></li>
        <li class="profil-app"><span><strong>Aplikasi Android</strong>Unduh ke HP kamu</span>${playBadge()}</li>
        ${isAdmin ? `<li><a href="/admin" ${BOOST}>Halaman admin<span aria-hidden="true">›</span></a></li>` : ""}
        <li><a href="/api/auth/logout" hx-boost="false">Keluar</a></li>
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

export function adminLoginPage(error?: string): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="mx-auto max-w-sm">
      ${backLink()}
      <h1 class="font-disp tracking-tight mb-1 text-xl font-semibold">Login admin</h1>
      <p class="mb-6 text-sm text-brand-textSecondary">Hanya untuk peninjau data.</p>
      ${err}
      <form hx-post="/api/admin/login" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="space-y-4 rounded-xl border border-brand-divider bg-white p-6">
        ${field("password", "Password", "", { type: "password", required: true })}
        <button class="w-full rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk</button>
      </form>
    </div>`;
  return layout({ title: "Login admin", active: "admin-login", admin: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

function badge(text: string, cls: string): string {
  return `<span class="rounded px-2 py-0.5 text-xs font-medium ${cls}">${esc(text)}</span>`;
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
