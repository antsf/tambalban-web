import { esc, layout, errorToast, field, checkbox } from "./layout";
import { button, card, pageHeading, type AdminViewActor } from "./components";
import { SITE_URL } from "../lib/site";
import { isDialablePhoneValue, normalizeIndonesianWhatsapp } from "../lib/contact";
import { isIndonesiaCoordinate } from "../lib/validation";
import type { Workshop, UnverifiedSubmission, AdminUser, Review } from "../lib/supabase";
import type { ModeratedWorkshop } from "../lib/moderation";
import type { UserAccess } from "../lib/access";

const SERVICE_LABELS: Array<[keyof Pick<Workshop, "motorcycle_tyres" | "car_tyres" | "truck_tyres" | "tubeless_repair" | "vulcanizer" | "balancing" | "spooring" | "roadside_service">, string]> = [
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

const CLIENT_CONTACT_GUARDS = `function waDigits(s){if(typeof s!=='string'||!s.trim()||!/^[0-9+\\s().-]+$/.test(s.trim()))return null;let d=s.replace(/[^0-9]/g,'');if(d.startsWith('08'))d='62'+d.slice(1);if(!d.startsWith('62')||d.length-2<7||d.length>16)return null;return d;}
function telValue(s){if(typeof s!=='string'||!s.trim()||!/^[0-9+\\s().-]+$/.test(s.trim())||s.replace(/[^0-9]/g,'').length<7)return null;return s;}`;

const MAP_JS = `
${CLIENT_ESC}
${CLIENT_CONTACT_GUARDS}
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
  const wa=waDigits(w.whatsapp);
  if(wa) h.push('<a class="rounded-lg bg-brand-primary px-3 py-1.5 text-center font-medium text-white hover:bg-brand-primaryHover" href="https://wa.me/'+esc(wa)+'">WhatsApp</a>');
  const telnum=telValue(w.phone);
  if(telnum) h.push('<a class="rounded-lg border border-brand-divider px-3 py-1.5 text-center font-medium text-brand-onSurface hover:bg-brand-surface" href="tel:'+esc(telnum)+'">Telepon</a>');
  if(w.website) h.push('<a class="rounded-lg border border-brand-divider px-3 py-1.5 text-center font-medium text-brand-onSurface hover:bg-brand-surface" target="_blank" rel="noopener" href="'+esc(w.website)+'">Website</a>');
  h.push('</div>');
  h.push('</div>');
  return h.join('');
}
function rowHtml(w){
  const city=esc(w.city||'');
  const telnum=telValue(w.phone);
  const tel=telnum? '<a class="font-medium text-brand-primary hover:underline" href="tel:'+esc(telnum)+'">Telepon</a>':'';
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

export function homePage(session: { email: string | null; admin: boolean; adminActor?: AdminViewActor } = { email: null, admin: false }, flash = ""): string {
  const body = `
    <div class="discovery">
      ${flash}
      <div class="discovery-heading">${pageHeading('Cari tambal ban.', 'Pilih area, temukan bengkel, lalu hubungi langsung.')}<span class="discovery-promise">Tanpa akun · Langsung ke bengkel</span></div>
      <div class="discovery-locator">
        <form id="discovery-area" role="search" aria-label="Cari kota atau daerah" class="area-form">
          <div class="search-field"><label for="area-query">Mau cari di mana?</label><input id="area-query" name="area" type="search" class="input" placeholder="Kota atau daerah, mis. Surabaya" required minlength="3" maxlength="200" aria-describedby="area-status" /></div>
          ${button('Cari area', { type: 'submit' })}
        </form>
        <span class="locator-divider" aria-hidden="true">atau</span>
        ${button('Gunakan lokasi saya', { variant: 'outline', action: 'locate' })}
        <a class="btn results-jump" data-variant="outline" href="#results-panel">Lihat daftar ↓</a>
      </div>
      <p id="area-status" class="toolbar-hint" role="status" aria-live="polite">Cari kota atau gunakan lokasi perangkat. Tidak perlu masuk.</p>
      <p id="location-status" role="status" aria-live="polite"></p>
      <div class="discovery-grid">
        <section class="map-panel" aria-label="Peta lokasi bengkel">
          <div id="map" data-map="discovery" role="region" aria-label="Peta bengkel terverifikasi"></div>
          <div class="map-caption"><span class="map-key"><i aria-hidden="true"></i>Lokasi bengkel</span><span>Data terverifikasi & OpenStreetMap</span></div>
        </section>
        ${card(`<header class="results-heading"><h2 id="results-title">Bengkel di area peta</h2><p id="count" role="status" aria-live="polite">Memuat bengkel…</p></header>
          <form id="discovery-search" role="search" aria-label="Filter bengkel di area peta" class="results-search">
            <label for="q">Nama atau alamat bengkel</label><div class="results-search-input"><input id="q" name="search" type="search" class="input" placeholder="Filter di area ini…" aria-describedby="search-help" />${button('Filter', { type: 'submit', variant: 'outline' })}</div>
            <p id="search-help" class="field-hint">Hanya menyaring area peta, bukan mencari kota.</p>
          </form>
          <div id="map-status" aria-busy="true"><p id="map-hint" role="status" aria-live="polite">Memuat lokasi bengkel…</p><button id="retry-map" type="button" class="btn" data-variant="outline" data-action="retry-map" hidden>Coba lagi</button></div>
          <ul id="results-list" aria-label="Daftar bengkel yang tampil di peta"></ul>
          <div id="discovery-empty" class="discovery-empty" hidden><h3>Belum menemukan bengkel?</h3><p>Coba area yang lebih luas atau hapus filter nama. Data di sini belum mencakup semua bengkel.</p><div class="empty-actions">${button('Perluas area', { variant: 'outline', action: 'expand-area' })}${button('Hapus filter', { variant: 'ghost', action: 'clear-search' })}</div></div>
          <p class="results-footnote">Jam buka dan layanan dapat berubah. Konfirmasi dulu ke bengkel.</p>`, "results-panel", "results-panel")}
      </div>
      <div class="contribution-note"><p>Ada bengkel yang belum tercatat?</p><a href="/submit">Tambah lokasi bengkel →</a></div>
      <noscript><p class="alert">Peta memerlukan JavaScript. Aktifkan JavaScript untuk mencari lokasi bengkel.</p></noscript>
    </div>`;
  return layout({ title: "Peta", active: "home", maps: true, bodyClass: "flex min-h-screen flex-col", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined }, body);
}

export function workshopDetailPage(
  w: Workshop | null,
  session: { email: string | null; admin: boolean; adminActor?: AdminViewActor } = { email: null, admin: false },
): string {
  if (!w) {
    return layout(
      { title: "Bengkel tidak ditemukan", active: "", bodyClass: "flex min-h-screen flex-col", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined },
      `<div class="mx-auto max-w-md rounded-xl border border-brand-divider bg-white p-8 text-center"><h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Bengkel tidak ditemukan</h1><p class="mb-6 text-sm text-brand-textSecondary">Data tidak tersedia atau belum terverifikasi.</p><a href="/" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Kembali ke peta</a></div>`,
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

  const MONO_LABELS = new Set(["Telepon", "WhatsApp"]);
  const detailRows = rows
    .filter(([, v]) => v)
    .map(
      ([label, v]) =>
        `<div class="flex justify-between gap-4 border-b border-brand-divider py-2 text-sm"><dt class="text-brand-textSecondary">${esc(label)}</dt><dd class="font-medium text-brand-onSurface${MONO_LABELS.has(label) ? " font-plexmono" : ""}">${esc(v!)}</dd></div>`,
    )
    .join("");

  const waDigits = normalizeIndonesianWhatsapp(w.whatsapp);
  const phoneDialable = isDialablePhoneValue(w.phone);
  const imgNote = `<p id="img-note" class="text-sm text-brand-textSecondary" style="${w.image_url ? "display:none" : ""}">Foto belum tersedia.</p>`;
  const imgEl = w.image_url
    ? `<img src="${esc(w.image_url)}" alt="${esc(w.name)}" class="aspect-video w-full rounded-xl border border-brand-divider object-cover" onerror="this.onerror=null;this.style.display='none';var n=document.getElementById('img-note');if(n)n.style.display='';" />`
    : "";
  const contactNote = waDigits || phoneDialable ? "" : `<p class="text-sm text-brand-textSecondary">Kontak belum dicatat untuk bengkel ini.</p>`;
  const body = `
    <div class="mx-auto max-w-2xl space-y-6">
      <a href="/" class="text-sm font-medium text-brand-primary hover:underline">&larr; Kembali ke peta</a>
      <div>
        <h1 class="font-disp tracking-tight text-2xl font-semibold text-brand-onSurface">${esc(w.name)}</h1>
        <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-brand-textSecondary">
          ${badge("Terverifikasi", "bg-brand-tertiaryContainer text-brand-onTertiaryContainer")}
          ${w.city ? `<span>${esc(w.city)}</span>` : ""}
          ${w.source === "osm" ? `<span class="text-xs text-brand-textSecondary">(OpenStreetMap)</span>` : ""}
        </p>
      </div>

      ${imgEl}${imgNote}${contactNote}

      <dl class="rounded-xl border border-brand-divider bg-white px-5 py-2">
        ${detailRows}
        ${svc.length ? `<div class="flex justify-between gap-3 border-b border-brand-divider py-2 text-sm"><dt class="text-brand-textSecondary">Layanan</dt><dd class="flex flex-wrap justify-end gap-1.5">${svc.map((s) => badge(s, "bg-brand-surfaceContainerLow text-brand-onSurfaceVariant")).join("")}</dd></div>` : ""}
      </dl>

      <div class="flex flex-wrap gap-3">
        ${waDigits ? `<a class="flex-1 rounded-lg bg-brand-primary px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand-primaryHover" href="https://wa.me/${esc(waDigits)}">WhatsApp</a>` : ""}
        ${phoneDialable ? `<a class="flex-1 rounded-lg border border-brand-divider px-4 py-2 text-center text-sm font-medium text-brand-onSurface hover:bg-brand-surface" href="tel:${esc(w.phone)}">Telepon</a>` : ""}
        ${isIndonesiaCoordinate(w.lat, w.lon) ? `<a class="flex-1 rounded-lg border border-brand-divider px-4 py-2 text-center text-sm font-medium text-brand-onSurface hover:bg-brand-surface" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${w.lat}&mlon=${w.lon}#map=16/${w.lat}/${w.lon}">Buka lokasi</a>` : ""}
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

  return layout({ title: w.name, active: "", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined, bodyClass: "flex min-h-screen flex-col", canonical: `${SITE_URL}/workshops/${w.id}`, jsonLd }, body);
}

export function workshopDetailUnavailablePage(
  session: { email: string | null; admin: boolean; adminActor?: AdminViewActor } = { email: null, admin: false },
  retryPath?: string,
): string {
  const retry = retryPath ? `<a href="${esc(retryPath)}" class="inline-block rounded-lg border border-brand-divider px-4 py-2 text-sm font-medium text-brand-onSurface hover:bg-brand-surface">Coba lagi</a>` : "";
  return layout(
    { title: "Gagal memuat bengkel", active: "", bodyClass: "flex min-h-screen flex-col", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined },
    `<div class="mx-auto max-w-md rounded-xl border border-brand-divider bg-white p-8 text-center"><h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Gagal memuat bengkel</h1><p class="mb-6 text-sm text-brand-textSecondary">Penyimpanan bengkel sedang terganggu. Status bengkel ini belum bisa ditampilkan.</p><div class="flex flex-wrap justify-center gap-3"><a href="/" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Kembali ke peta</a>${retry}</div></div>`,
  );
}

export function loginPage(error?: string, session: { email: string | null; admin: boolean; adminActor?: AdminViewActor } = { email: null, admin: false }): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="auth-page">
      ${pageHeading("Masuk", "Akun yang sama berlaku di aplikasi Android maupun web.")}
      ${err}
      <form hx-post="/api/auth/login" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, autocomplete: "current-password" })}
        <button type="button" class="btn" data-variant="ghost" data-action="toggle-password" aria-controls="password" aria-pressed="false">Tampilkan password</button>
        ${button("Masuk", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Belum punya akun?
        <a href="/register" class="font-medium text-brand-primary hover:underline">Daftar</a></p>
    </div>`;
  return layout({ title: "Masuk", active: "login", bodyClass: "flex min-h-screen flex-col", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined }, body);
}

export function registerPage(error?: string, session: { email: string | null; admin: boolean; adminActor?: AdminViewActor } = { email: null, admin: false }): string {
  const err = error ? errorToast(error) : "";
  const body = `
    <div class="auth-page">
      ${pageHeading("Daftar akun", "Bantu melengkapi peta tambal ban di sekitar Anda.")}
      ${err}
      <form hx-post="/api/auth/register" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
        ${field("email", "Email", "", { type: "email", placeholder: "nama@email.com", required: true, autocomplete: "email" })}
        ${field("password", "Password", "", { type: "password", required: true, hint: "Minimal 8 karakter.", autocomplete: "new-password" })}
        ${button("Daftar", { type: "submit", className: "full-width" })}
      </form>
      <p class="mt-4 text-center text-sm text-brand-textSecondary">Sudah punya akun?
        <a href="/login" class="font-medium text-brand-primary hover:underline">Masuk</a></p>
    </div>`;
  return layout({ title: "Daftar", active: "register", bodyClass: "flex min-h-screen flex-col", admin: session.admin, adminActor: session.adminActor, user: session.email ?? undefined }, body);
}

export function submitPage(loggedInEmail: string | null, isAdmin = false, error?: string, actor?: AdminViewActor): string {
  if (!loggedInEmail) {
    const body = isAdmin
      ? `
      <div class="mx-auto max-w-sm rounded-xl border border-brand-divider bg-white p-8 text-center">
        <h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Sesi admin terpisah dari akun kontributor</h1>
        <p class="mb-6 text-sm text-brand-textSecondary">Sesi admin hanya untuk peninjauan. Untuk menambah bengkel, masuk dengan akun kontributor (email & password yang sama di aplikasi Android).</p>
        <a href="/login" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk sebagai kontributor</a>
        <p class="mt-3 text-sm text-brand-textSecondary">Belum punya akun? <a href="/register" class="font-medium text-brand-primary hover:underline">Daftar</a></p>
      </div>`
      : `
      <div class="mx-auto max-w-sm rounded-xl border border-brand-divider bg-white p-8 text-center">
        <h1 class="font-disp tracking-tight mb-2 text-xl font-semibold">Masuk dulu untuk menambah</h1>
        <p class="mb-6 text-sm text-brand-textSecondary">Setiap tambahan tercatat atas nama akunmu.</p>
        <a href="/login" class="inline-block rounded-lg bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primaryHover">Masuk</a>
        <p class="mt-3 text-sm text-brand-textSecondary">Belum punya akun? <a href="/register" class="font-medium text-brand-primary hover:underline">Daftar</a></p>
      </div>`;
    return layout({ title: "Tambah bengkel", active: "submit", admin: isAdmin, adminActor: actor, bodyClass: "flex min-h-screen flex-col" }, body);
  }
  const err = error ? errorToast(error) : "";
  const services = SERVICE_LABELS.map(([k, label]) => checkbox(k, label, false)).join("");
  const body = `
    <div class="mx-auto max-w-2xl">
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
              class="w-full rounded-lg border border-brand-divider px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primaryContainer" />
            <button type="button" data-action="geocode" class="btn shrink-0">Cari</button>
          </div>
          <p id="geocode-msg" aria-live="polite" class="mt-1 text-xs text-brand-textSecondary"></p>
        </div>
        <form hx-post="/api/submissions" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="space-y-4">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="lat" class="mb-1 block text-sm font-medium text-brand-onSurface">Latitude</label>
              <input id="lat" name="lat" type="number" step="any" min="-11" max="6" required
                class="w-full rounded-lg border border-brand-divider px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primaryContainer" />
            </div>
            <div>
              <label for="lon" class="mb-1 block text-sm font-medium text-brand-onSurface">Longitude</label>
              <input id="lon" name="lon" type="number" step="any" min="95" max="141" required
                class="w-full rounded-lg border border-brand-divider px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primaryContainer" />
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
          ${button("Kirim untuk ditinjau", { type: "submit", className: "full-width" })}
        </form>
      </div>
    </div>`;
  return layout({ title: "Tambah bengkel", active: "submit", admin: isAdmin, adminActor: actor, user: loggedInEmail ?? undefined, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

// The old single error-string argument remains supported; no credentials are rendered.
export function adminLoginPage(modeOrError: string = "legacy", error?: string): string {
  const mode = modeOrError === "roles" ? "roles" : "legacy";
  const message = ["legacy", "roles"].includes(modeOrError) ? error : modeOrError;
  const body = `<div class="auth-page">
    ${pageHeading("Login admin", mode === "roles" ? "Masuk dengan akun yang memiliki peran admin. Hak akses diperiksa oleh server." : "Akses pemulihan dengan password bersama. Ini bukan identitas akun admin.")}
    ${message ? errorToast(message) : ""}
    <form hx-post="${mode === "roles" ? "/api/auth/login" : "/api/admin/login"}" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" class="card form-card">
      ${mode === "roles" ? field("email", "Email akun admin", "", { type: "email", required: true, autocomplete: "username" }) : ""}
      ${field("password", mode === "roles" ? "Password akun" : "Password pemulihan", "", { type: "password", required: true, autocomplete: "current-password" })}
      ${button("Masuk", { type: "submit", className: "full-width" })}
      ${mode === "legacy" ? '<p class="field-hint">Menolak kiriman dan mengubah status pengguna memerlukan <a class="contact-link" href="/login">login akun admin</a>.</p>' : ""}
    </form></div>`;
  return layout({ title: "Login admin", active: "login" }, body);
}

// Private moderation fields only: never add these to public Workshop serialization.
type PrivateModeration = Partial<Pick<ModeratedWorkshop, "moderation_status" | "rejection_reason" | "decided_by" | "decided_at">>;
export type PrivateWorkshop = Workshop & PrivateModeration & { user_id?: string | null };
// Keep pre-rollout minimal UnverifiedSubmission callers source-compatible.
export type PrivateSubmission = UnverifiedSubmission & PrivateModeration & { verified?: boolean };
export type AdminUserView = AdminUser & Partial<Pick<UserAccess, "role" | "status">>;
function moderationState(row: PrivateModeration & { verified?: boolean }): "pending" | "approved" | "rejected" {
  // Verified data is terminal even if a stale DTO says pending.
  return row.verified ? "approved" : row.moderation_status ?? "pending";
}
const MODERATION_LABELS = { pending: "Menunggu peninjauan", approved: "Disetujui", rejected: "Ditolak" };
function moderationFeedback(row: PrivateWorkshop, showActor = false): string {
  const state = moderationState(row);
  return `<p class="moderation-state"><span class="badge" data-status="${state}">${MODERATION_LABELS[state]}</span></p>
    ${state === "rejected" && row.rejection_reason ? `<p class="moderation-reason"><strong>Alasan penolakan:</strong> ${esc(row.rejection_reason)}</p>` : ""}
    ${row.decided_at ? `<p class="field-hint">Diputuskan ${esc(fmtDate(row.decided_at))}${showActor && row.decided_by ? ` · akun ${esc(row.decided_by)}` : ""}</p>` : ""}`;
}
function accountGuidance(actor?: AdminViewActor): string {
  return actor?.kind === "user" ? "" : '<div class="alert"><p>Akses pemulihan legacy bukan identitas akun admin. Menolak kiriman dan mengubah status pengguna memerlukan <a class="contact-link" href="/login">login akun admin</a>.</p></div>';
}
function rejectionDialog(actor?: AdminViewActor): string {
  if (actor?.kind !== "user") return "";
  return `<dialog id="reject-dialog" class="dialog" data-reject-dialog aria-labelledby="reject-title" aria-describedby="reject-description">
    <div class="card moderation-dialog"><header><h2 id="reject-title">Tolak kiriman</h2><p id="reject-description">Kiriman tetap disimpan dan tidak diterbitkan. Kontributor dapat melihat alasan ini. Penolakan tidak dapat diubah menjadi persetujuan.</p></header>
    <form data-reject-form hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]">
      <section class="field"><label class="label" for="rejection-reason">Alasan penolakan</label><textarea id="rejection-reason" name="reason" class="textarea" required maxlength="500" rows="4" aria-describedby="reason-hint" autofocus></textarea><p id="reason-hint" class="field-hint">Wajib diisi, maksimal 500 karakter. Jelaskan apa yang perlu diperbaiki.</p><div data-reject-feedback role="alert" aria-live="assertive"></div></section>
      <footer class="moderation-actions">${button("Batal", { variant: "outline", action: "cancel-rejection" })}${button("Tolak kiriman", { type: "submit", variant: "destructive" })}</footer>
    </form></div></dialog>`;
}
function moderationActions(row: PrivateSubmission | PrivateWorkshop, actor?: AdminViewActor): string {
  const pending = moderationState(row) === "pending";
  const path = `/api/admin/submissions/${esc(encodeURIComponent(row.id))}`;
  return `${pending ? `<button type="button" class="btn" hx-post="${path}/publish" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="this" hx-confirm="Terbitkan ${esc(row.name)}? Persetujuan tidak dapat dibatalkan." aria-label="Terbitkan ${esc(row.name)}">Terbitkan</button>
    ${actor?.kind === "user" ? `<button type="button" class="btn" data-variant="outline" data-action="reject-submission" data-reject-url="${path}/reject" data-reject-name="${esc(row.name)}" aria-haspopup="dialog" aria-controls="reject-dialog" aria-label="Tolak ${esc(row.name)}">Tolak</button>` : ""}` : ""}
    <button type="button" class="btn" data-variant="destructive" hx-post="${path}/remove" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="this" hx-confirm="Hapus permanen ${esc(row.name)}? Data akan hilang. Ini bukan penolakan dengan alasan." aria-label="Hapus permanen ${esc(row.name)}">Hapus permanen</button>`;
}
function submissionCard(row: PrivateSubmission, actor?: AdminViewActor): string {
  const link = row.lat != null && row.lon != null
    ? `<a class="text-brand-primary hover:underline" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${row.lat}&mlon=${row.lon}#map=17/${row.lat}/${row.lon}">Lihat di peta</a>`
    : "";
  const meta = [
    row.city ? esc(row.city) : "",
    row.province ? esc(row.province) : "",
    row.phone ? `Telp: <span class="font-plexmono">${esc(row.phone)}</span>` : "",
    row.whatsapp ? `WA: <span class="font-plexmono">${esc(row.whatsapp)}</span>` : "",
    row.opening_hours ? `Jam: ${esc(row.opening_hours)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<li id="wksp-${esc(row.id)}" data-id="${esc(row.id)}" class="rounded-xl border border-brand-divider bg-white p-4">
    <div class="flex items-start gap-3">
      <input type="checkbox" class="q-cb checkbox mt-1" data-id="${esc(row.id)}" aria-label="Pilih ${esc(row.name)}" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="font-disp font-semibold text-brand-onSurface">${esc(row.name)}</h3>
            ${meta ? `<p class="mt-1 text-sm text-brand-textSecondary">${meta}</p>` : ""}
            ${row.address ? `<p class="mt-1 text-sm text-brand-textSecondary">${esc(row.address)}</p>` : ""}
            <p class="mt-1 text-xs text-brand-textSecondary">Dikirim <span class="font-plexmono">${fmtDate(row.created_at)}</span>${row.user_id ? ` · user <span class="font-plexmono">${esc(row.user_id.slice(0, 8))}</span>` : ""}</p>
          </div>
          <div class="moderation-actions">
            ${link}
            ${moderationActions(row, actor)}
          </div>
        </div>
      </div>
    </div>
  </li>`;
}



export function adminQueueEmpty(): string {
  return `<li class="rounded-xl border border-brand-divider bg-white p-8 text-center text-sm text-brand-textSecondary">Tidak ada kiriman menunggu peninjauan.</li>`;
}

export function adminQueuePage(rows: PrivateSubmission[], actor?: AdminViewActor): string {
  const pending = rows.filter(row => moderationState(row) === "pending");
  const list = pending.length ? pending.map(row => submissionCard(row, actor)).join("") : adminQueueEmpty();
  const body = `
    <div class="flex items-center justify-between">
      <h1 class="font-disp tracking-tight text-lg font-semibold text-brand-onSurface">Antrian kiriman (${pending.length})</h1>
      <a href="/admin" class="text-sm text-brand-primary hover:underline">Muat ulang</a>
    </div>
    ${accountGuidance(actor)}
    <div id="bulk-bar" class="hidden mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-brand-tertiaryContainer bg-brand-tertiaryContainer px-4 py-3">
      <span id="bulk-count" class="text-sm font-medium text-brand-onTertiaryContainer"></span>
      <form data-bulk-action="publish" hx-post="/api/admin/bulk/publish" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-sync="#bulk-bar:drop" hx-disabled-elt="#bulk-bar button" hx-confirm="Terbitkan kiriman terpilih? Persetujuan tidak dapat dibatalkan.">${button("Terbitkan terpilih", { type: "submit" })}</form>
      <form data-bulk-action="remove" hx-post="/api/admin/bulk/remove" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-sync="#bulk-bar:drop" hx-disabled-elt="#bulk-bar button" hx-confirm="Hapus permanen kiriman terpilih? Data akan hilang. Ini bukan penolakan dengan alasan.">${button("Hapus permanen terpilih", { type: "submit", variant: "destructive" })}</form>
      ${button("Batal", { variant: "ghost", action: "bulk-clear" })}
    </div>
    <div class="mt-3 flex items-center gap-2 text-sm text-brand-onSurfaceVariant">
      <input type="checkbox" data-select-all class="checkbox" aria-label="Pilih semua" />
      <span>Pilih semua</span>
    </div>
    <ul id="queue" class="mt-2 space-y-3">${list}</ul>
    <p class="mt-6 text-xs text-brand-textSecondary">Terbitkan menyetujui dan mengunci kiriman. Tolak menyimpan kiriman beserta alasan untuk kontributor. Hapus permanen menghilangkan data; bukan penolakan.</p>
    ${rejectionDialog(actor)}`;
  return layout({ title: "Antrian admin", active: "admin", admin: true, adminActor: actor, bodyClass: "flex min-h-screen flex-col" }, body);
}

export interface AdminDataQuery {
  search?: string;
  verified?: string;
  source?: string;
  limit?: number;
  offset?: number;
}

function badge(text: string, cls: string): string {
  return `<span class="rounded-full px-2 py-0.5 text-xs font-medium ${cls}">${esc(text)}</span>`;
}

function adminDataRow(row: PrivateWorkshop, actor?: AdminViewActor): string {
  const services = SERVICE_LABELS.filter(([k]) => row[k]).map(([, label]) => label);
  const svc = services.length
    ? `<p class="mt-1 text-xs text-brand-textSecondary">${services.map((s) => badge(s, "bg-brand-surfaceContainerLow text-brand-onSurfaceVariant")).join(" ")}</p>`
    : "";
  const link = row.lat != null && row.lon != null
    ? `<a class="text-brand-primary hover:underline" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${row.lat}&mlon=${row.lon}#map=17/${row.lat}/${row.lon}">Lihat di peta</a>`
    : "";
  const meta = [
    row.city ? esc(row.city) : "",
    row.province ? esc(row.province) : "",
    row.phone ? `Telp: <span class="font-plexmono">${esc(row.phone)}</span>` : "",
    row.opening_hours ? `Jam: ${esc(row.opening_hours)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<li id="wksp-${esc(row.id)}" data-id="${esc(row.id)}" class="rounded-xl border border-brand-divider bg-white p-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="font-disp font-semibold text-brand-onSurface">${esc(row.name)}</h3>
          ${row.source === "osm" ? badge("OSM", "bg-brand-primaryContainer text-brand-onPrimaryContainer") : badge("pengguna", "bg-brand-primary text-white")}
          ${moderationFeedback(row, true)}
        </div>
        ${meta ? `<p class="mt-1 text-sm text-brand-textSecondary">${meta}</p>` : ""}
        ${row.address ? `<p class="mt-1 text-sm text-brand-textSecondary">${esc(row.address)}</p>` : ""}
        ${svc}
        <p class="mt-1 text-xs text-brand-textSecondary">Dibuat <span class="font-plexmono">${fmtDate(row.created_at)}</span>${row.verified_at ? ` · diterbitkan <span class="font-plexmono">${fmtDate(row.verified_at)}</span>` : ""}</p>
      </div>
      <div class="moderation-actions">
        ${link}
        ${moderationActions(row, actor)}
      </div>
    </div>
  </li>`;
}

export function adminDataList(rows: PrivateWorkshop[], actor?: AdminViewActor): string {
  if (!rows.length) {
    return `<li class="rounded-xl border border-brand-divider bg-white p-8 text-center text-sm text-brand-textSecondary">Tidak ada data yang cocok.</li>`;
  }
  return rows.map(row => adminDataRow(row, actor)).join("");
}



export function adminAllDataPage(rows: PrivateWorkshop[], query: AdminDataQuery, actor?: AdminViewActor): string {
  const sel = (name: string, value: string | undefined, options: Array<[string, string]>, label: string) =>
    `<select name="${name}" aria-label="${label}" hx-get="/api/admin/workshops" hx-target="#data-list" hx-swap="innerHTML" hx-trigger="change"
        hx-include="closest form" class="select" >
      <option value="">${esc(options[0][1])}</option>
      ${options
        .slice(1)
        .map(([v, label]) => `<option value="${v}" ${value === v ? "selected" : ""}>${esc(label)}</option>`)
        .join("")}
    </select>`;
  const limit = query.limit ?? 100;
  const offset = query.offset ?? 0;
  const hasMore = rows.length >= limit;
  const body = `
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h1 class="font-disp tracking-tight text-lg font-semibold text-brand-onSurface">Semua data</h1>
        <a href="/admin/data" class="text-sm text-brand-primary hover:underline">Muat ulang</a>
      </div>
      <form hx-get="/api/admin/workshops" hx-target="#data-list" hx-swap="innerHTML" hx-sync="closest form:replace" class="flex flex-wrap items-center gap-2">
        <input type="hidden" name="limit" value="${limit}" />
        <input name="search" type="search" value="${esc(query.search ?? "")}" placeholder="Cari nama / alamat / kota…" aria-label="Cari nama, alamat, atau kota"
          class="w-full rounded-lg border border-brand-divider px-3 py-2 text-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primaryContainer sm:w-64" />
        ${sel("verified", query.verified, [["", "Semua status"], ["false", "Belum terverifikasi"], ["true", "Terverifikasi"]], "Filter status")}
        ${sel("source", query.source, [["", "Semua sumber"], ["user", "Pengguna"], ["osm", "OSM"]], "Filter sumber")}
        <button class="rounded-lg bg-brand-onSurface px-4 py-2 text-sm font-medium text-white hover:bg-brand-onSurfaceVariant">Terapkan</button>
      </form>
      <div id="data-wrap">
        <ul id="data-list" data-offset="${offset}" data-limit="${limit}" data-exhausted="${!hasMore}" class="space-y-3">${adminDataList(rows, actor)}</ul>
        ${button("Muat lebih banyak", { variant: "outline", action: "load-more", id: "load-more", className: "mt-4 full-width", hidden: !hasMore })}
      </div>
      ${accountGuidance(actor)}
      <p class="text-xs text-brand-textSecondary">Hanya kiriman menunggu dapat disetujui atau ditolak. Persetujuan dan penolakan tidak dapat dibatalkan. Hapus permanen berbeda dari penolakan.</p>
      ${rejectionDialog(actor)}
    </div>`;
  return layout({ title: "Data admin", active: "data", admin: true, adminActor: actor, bodyClass: "flex min-h-screen flex-col" }, body);
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function adminUserRow(u: AdminUserView, actor?: AdminViewActor, lastActiveAdmin = false): string {
  const self = actor?.kind === "user" && actor.userId === u.id;
  const guard = u.status === "active" && (self || (u.role === "admin" && lastActiveAdmin));
  const knownStatus = u.status === "active" || u.status === "suspended";
  const target = u.status === "active" ? "suspended" : "active";
  const label = target === "suspended" ? "Tangguhkan" : "Aktifkan kembali";
  const action = guard
    ? `<button type="button" class="btn" data-variant="outline" disabled aria-describedby="guard-${esc(u.id)}">${label}</button><p id="guard-${esc(u.id)}" class="field-hint">${self ? "Akun Anda tidak dapat ditangguhkan dari sesi ini." : "Admin aktif terakhir tidak dapat ditangguhkan."}</p>`
    : actor?.kind === "user" && knownStatus
      ? `<form hx-post="/api/admin/users/${esc(encodeURIComponent(u.id))}/status" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button" hx-sync="this:drop" hx-confirm="${target === "suspended" ? "Tangguhkan" : "Aktifkan kembali"} ${esc(u.email ?? u.id)}?${target === "suspended" ? " Semua sesi pengguna akan dihentikan." : ""}"><input type="hidden" name="status" value="${target}" />${button(label, { type: "submit", variant: "outline" })}</form>`
      : `<span class="field-hint">${knownStatus ? "Perlu login akun admin" : "Status belum tersedia"}</span>`;
  return `<tr id="user-${esc(u.id)}"><td><div>${esc(u.email ?? "—")}</div><div class="font-plexmono field-hint">${esc(u.id)}</div></td>
    <td>${esc(u.phone ?? "—")}</td><td>${u.role === "admin" ? "Admin" : u.role === "user" ? "Pengguna" : "—"}</td>
    <td><span class="badge"${knownStatus ? ` data-status="${u.status}"` : ""}>${u.status === "active" ? "Aktif" : u.status === "suspended" ? "Ditangguhkan" : "—"}</span></td>
    <td>${esc(fmtDate(u.created_at))}</td><td>${u.last_sign_in_at ? esc(fmtDate(u.last_sign_in_at)) : "—"}</td><td>${action}</td></tr>`;
}
export function adminUsersPage(users: AdminUserView[], total: number, query: { search?: string }, actor?: AdminViewActor): string {
  // Advisory only. A filtered/incomplete list cannot prove how many active admins exist.
  const complete = !query.search && users.length >= total;
  const lastActiveAdmin = complete && users.filter(u => u.role === "admin" && u.status === "active").length === 1;
  const rows = users.length ? users.map(u => adminUserRow(u, actor, lastActiveAdmin)).join("")
    : '<tr><td colspan="7">Tidak ada pengguna yang cocok.</td></tr>';
  const body = `${pageHeading(`Pengguna (${total})`, "Kelola akses akun. Penangguhan menghentikan semua sesi; pengaktifan kembali tidak memulihkan sesi lama.")}
    ${accountGuidance(actor)}
    <form method="get" action="/admin/users" class="moderation-actions"><label class="sr-only" for="user-search">Cari pengguna</label><input id="user-search" class="input" name="search" type="search" value="${esc(query.search ?? "")}" placeholder="Cari email atau nama…" />${button("Cari", { type: "submit" })}</form>
    <div class="table-region" role="region" aria-label="Daftar pengguna" tabindex="0"><table class="table"><caption class="sr-only">Akun, peran, status dan tindakan</caption><thead><tr>
      ${["Email / ID", "Telepon", "Peran", "Status", "Dibuat", "Masuk terakhir", "Tindakan"].map(label => `<th scope="col">${label}</th>`).join("")}
    </tr></thead><tbody>${rows}</tbody></table></div>
    <p class="field-hint">Server selalu memeriksa perlindungan admin aktif terakhir dan akun Anda. Kontrol yang dinonaktifkan hanya petunjuk; tidak menggantikan pemeriksaan server.</p>
    ${total > users.length ? `<p class="field-hint">Menampilkan ${users.length} dari ${total} pengguna.</p>` : ""}`;
  return layout({ title: "Pengguna", active: "users", admin: true, adminActor: actor }, body);
}

// Routes must supply only the authenticated contributor's rows; this renderer performs no lookup.
export function ownSubmissionsPage(rows: PrivateWorkshop[], session: { email: string | null; admin: boolean; adminActor?: AdminViewActor }): string {
  const list = rows.length ? `<ul class="owned-submissions">${rows.map(row => `<li class="card"><h2>${esc(row.name)}</h2><p>${esc([row.address, row.city].filter(Boolean).join(", "))}</p>${moderationFeedback(row)}<p class="field-hint">Dikirim ${esc(fmtDate(row.created_at))}</p>${moderationState(row) === "approved" ? `<a class="contact-link" href="/workshops/${esc(encodeURIComponent(row.id))}">Lihat bengkel yang diterbitkan</a>` : ""}</li>`).join("")}</ul>`
    : card('<h2>Belum ada kiriman</h2><p>Lokasi yang Anda kirim dan hasil peninjauannya akan tampil di sini.</p><a class="contact-link" href="/submit">Tambah bengkel</a>');
  const body = `${pageHeading("Kiriman saya", "Hanya kiriman akun Anda yang ditampilkan. Penolakan menyimpan kiriman beserta alasan; kiriman yang belum disetujui tidak muncul di peta publik.")}${session.admin ? '<p><a class="contact-link" href="/admin">Kembali ke antrian admin</a></p>' : ""}${list}`;
  return layout({ title: "Kiriman saya", active: "my-submissions", user: session.email ?? undefined, admin: session.admin, adminActor: session.adminActor }, body);
}

export function adminReviewsPage(
  reviews: Review[],
  emails: Map<string, string>,
  query: { rating?: number },
  actor?: AdminViewActor,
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
        <a href="/admin/reviews" class="text-sm text-brand-primary hover:underline">Muat ulang</a>
      </div>
      <form method="get" action="/admin/reviews" class="flex flex-wrap items-center gap-2">
        <select name="rating" aria-label="Filter rating" onchange="this.form.submit()"
          class="rounded-lg border border-brand-divider px-2 py-1.5 text-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primaryContainer">
          <option value="">Semua rating</option>
          ${ratingOptions}
        </select>
      </form>
      <ul class="space-y-3">${rows}</ul>
    </div>`;
  return layout({ title: "Ulasan", active: "reviews", admin: true, adminActor: actor, bodyClass: "flex min-h-screen flex-col" }, body);
}
