import { describe, expect, it, vi } from "vitest";
// @ts-expect-error Vitest runs in Node; Worker production deliberately has no Node ambient types.
import { readFileSync } from "node:fs";
// @ts-expect-error Vitest runs in Node; Worker production deliberately has no Node ambient types.
import { runInNewContext } from "node:vm";
import { layout, field, checkbox, errorToast } from "./layout";
import { adminLoginPage, daftarPage, daftarResults, homePage, loginPage, offlinePage, profilPage, registerPage, resetPasswordPage, submitPage, workshopDetailPage } from "./pages";
import { adminQueuePage, adminAllDataPage, adminEditPage, missingFields, relativeTime, storedPhoto } from "./admin";
import type { ReviewItem } from "../lib/moderation";
import { PLAY_URL } from "../lib/site";

const submission: ReviewItem = {
  id: "22222222-2222-4222-8222-000000000001", name: "Tambal Ban Jaya", lat: -6.25, lon: 106.79,
  address: "Jalan Radio Dalam", city: "Jakarta Selatan", province: null, district: null, phone: "0812 3456",
  whatsapp: null, website: null, instagram: null, opening_hours: "07.00-21.00", image_url: "/images/workshops/a.webp",
  source: "user", verified: false, verified_at: null, motorcycle_tyres: true, car_tyres: false, truck_tyres: false,
  tubeless_repair: true, vulcanizer: false, balancing: false, spooring: false, roadside_service: false,
  created_at: "2026-12-23T00:00:00.000Z", updated_at: "2026-12-23T00:00:00.000Z",
  user_id: "u1", sender_email: "pengirim@example.com",
  near: [{ id: "33333333-3333-4333-8333-000000000001", name: "JK Wheel", lat: -6.2504, lon: 106.79, meters: 42.4 }],
};
const second: ReviewItem = {
  ...submission, id: "22222222-2222-4222-8222-000000000002", name: "Ban <Pak> Slamet", address: null, phone: null,
  image_url: null, sender_email: '"><b>x</b>', near: [],
};
const NOW = new Date("2026-12-25T00:00:00.000Z");
const publish = (html: string) => /publish\?next=([^"]*)"/.exec(html)![1];

describe("admin screens", () => {
  it("shows the oldest submission with its warnings, data gaps and decisions", () => {
    const html = adminQueuePage([submission, second], {}, NOW);
    expect(html).toContain("2 menunggu, terlama dulu");
    expect(html).toContain("Dikirim 2 hari lalu oleh pengirim@example.com");
    expect(html).toContain("<strong>Mungkin ganda.</strong> JK Wheel sudah tayang 42 m dari sini.");
    expect(html).toContain('<span class="flag">1 bengkel dalam 100 m</span>');
    for (const flag of ["Tanpa foto", "Tanpa nomor", "Alamat kosong"]) expect(html).toContain(`<span class="flag">${flag}</span>`);
    expect(html).toContain('<dt>WhatsApp</dt><dd><span class="no-data">Belum ada data</span></dd>');
    expect(html).toContain('data-near-name="JK Wheel"');
    expect(html).toContain(`publish?next=${second.id}`);
    expect(html).toContain(`remove?next=${second.id}`);
    expect(html).toContain("Kiriman dan datanya hilang permanen, dan tidak bisa dikembalikan.");
    // Without an id, narrow screens show the list; with one, the review screen and its back bar.
    expect(html).toContain('data-view="list"');
    const opened = adminQueuePage([submission, second], { id: second.id }, NOW);
    expect(opened).toContain('data-view="review"');
    expect(opened).toContain("<span>2 dari 2</span>");
    expect(opened).toContain(`publish?next=${submission.id}`);
    expect(opened).not.toContain("Mungkin ganda");
  });
  it("escapes submitted text and never links a photo outside our storage", () => {
    const html = adminQueuePage([{ ...second, image_url: "https://tracker.example/x.jpg" }], {}, NOW);
    expect(html).toContain("Ban &lt;Pak&gt; Slamet");
    expect(html).not.toContain("<b>x</b>");
    expect(html).not.toContain("tracker.example");
    expect(html).toContain("Foto dari alamat luar, tidak ditampilkan");
    expect(storedPhoto("javascript:alert(1)")).toBeNull();
    expect(storedPhoto("https://tambalban.dpdns.org/images/workshops/a.webp")).not.toBeNull();
    expect(publish(adminQueuePage([second], {}, NOW))).toBe("");
  });
  it("points at incomplete data when the queue is empty, and reports the last decision", () => {
    const html = adminQueuePage([], { done: "published" });
    expect(html).toContain("Antrian kosong");
    expect(html).toContain('href="/admin/data?filter=tanpa-nomor"');
    expect(html).toContain("Diterbitkan.");
    expect(adminQueuePage([], { done: "constructor" })).not.toContain('class="alert');
  });
  it("offers both save buttons for a submission and one for a published workshop", () => {
    const pending = adminEditPage(submission, [submission], NOW);
    // Enter submits the first submit button: that one must not publish.
    expect(pending.indexOf('name="publish" value="0" hidden')).toBeLessThan(pending.indexOf('name="publish" value="1"'));
    expect(pending).toContain("Simpan &amp; tayangkan");
    expect(pending).toContain("Simpan saja");
    expect(pending).toContain('name="remove_image"');
    expect(pending).toContain('id="phone" name="phone" type="tel" value="0812 3456"');
    expect(pending).toContain('id="lat" name="lat" type="number" step="any"');
    const live = adminEditPage({ ...submission, verified: true }, [], NOW);
    expect(live).not.toContain('value="1" class="btn"');
    expect(live).toContain(">Simpan</button>");
    expect(live).toContain('href="/admin/data"');
  });
  it("lists what is missing, each row opening beside the list with the filters kept", () => {
    const rows = [{ ...submission, verified: true }, { ...second, verified: false }];
    const html = adminAllDataPage(rows, { filter: "tanpa-nomor" });
    expect(html).toContain('value="tanpa-nomor" checked');
    expect(html).toContain(`href="/admin/data?filter=tanpa-nomor&amp;id=${second.id}"`);
    expect(html).toContain("Kosong: alamat, nomor, foto");
    expect(html).toContain('data-view="list"');
    expect(missingFields({ ...submission, address: " " })).toEqual(["alamat"]);
  });
  it("offers the right action per status and source in the panel", () => {
    const panel = (item: typeof submission) => adminAllDataPage([item], { id: item.id }, undefined, undefined, item);
    const live = panel({ ...submission, verified: true });
    expect(live).toContain('data-view="review"');
    expect(live).toContain(`/api/admin/workshops/${submission.id}/unpublish?kembali=`);
    expect(live).toContain("Bengkel ini hilang dari peta web dan aplikasi Android.");
    expect(panel({ ...second, verified: false })).toContain(`href="/admin?id=${second.id}"`);
    expect(panel({ ...second, verified: false, source: "osm" })).toContain(`/api/admin/submissions/${second.id}/publish?kembali=`);
  });
  it("describes how long a submission has waited", () => {
    const ago = (ms: number) => relativeTime(new Date(NOW.getTime() - ms).toISOString(), NOW);
    expect([ago(5_000), ago(120_000), ago(9 * 3_600_000), ago(3 * 86_400_000)]).toEqual(["baru saja", "2 menit lalu", "9 jam lalu", "3 hari lalu"]);
    expect(relativeTime("2026-01-05T00:00:00.000Z", NOW)).toContain("2026");
    expect(relativeTime("", NOW)).toBe("pada waktu yang tidak tercatat");
  });
});

// UI1/UI2/UI3: the server contract stays real Hono HTML, not a mockup.
describe("shared Basecoat rendering", () => {
  it("uses the painted-sign accent with ink text, blue focus ring and the tyre logo", () => {
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const css = readFileSync(new URL('../styles/input.css', import.meta.url), 'utf8');
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const tokensJson = readFileSync(new URL('../../../docs/design/tokens.json', import.meta.url), 'utf8');
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const logo = readFileSync(new URL('../../public/icon.svg', import.meta.url), 'utf8');
    // input.css maps Basecoat names to generated tokens (docs/design/design-system.md #7);
    // the actual hex lives in tokens.json, checked below.
    expect(css).toMatch(/--primary:\s*var\(--color-brand-signal\);/i);
    expect(css).toMatch(/--primary-foreground:\s*var\(--color-brand-primary\);/i);
    expect(css).toMatch(/--ring:\s*var\(--color-focus\);/i);
    // No control may hide the keyboard focus ring.
    for (const file of ['./pages.ts', './admin.ts']) {
      // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
      expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toContain('outline-none');
    }
    expect(tokensJson).toMatch(/"primary":\s*\{\s*"\$value":\s*"#17181A"/i);
    expect(tokensJson).toMatch(/"signal":\s*\{\s*"\$value":\s*"#FFC400"/i);
    expect(logo).toContain('fill="#FFC400"');
    // The neo-brutalist hard shadow and press shift are gone for good.
    expect(css).not.toMatch(/shadow-hard|translate:\s*3px/);
  });
  it("keeps text at 12px or larger and form controls on the 3:1 border token", () => {
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const css = readFileSync(new URL('../styles/input.css', import.meta.url), 'utf8');
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const pages = readFileSync(new URL('./pages.ts', import.meta.url), 'utf8');
    const remSizes = [...css.matchAll(/font-size:\s*([0-9]*\.?[0-9]+)rem/g)].map((m) => Number(m[1]));
    expect(remSizes.length).toBeGreaterThan(0);
    expect(Math.min(...remSizes)).toBeGreaterThanOrEqual(0.75);
    expect(css).toMatch(/--input:\s*var\(--color-border-strong\);/);
    expect(pages).not.toMatch(/border-brand-divider[^"]*focus:border-brand-primary/);
  });
  it("opens locations in Google Maps and keeps hand-styled controls at 16px on phones", () => {
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const pages = ['./pages.ts', './admin.ts'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('');
    // Visitors get directions; the admin looks a spot up.
    expect(pages.match(/google\.com\/maps\/dir\/\?api=1&destination=/g)).toHaveLength(1);
    expect(pages.match(/google\.com\/maps\/search\/\?api=1&query=/g)).toHaveLength(1);
    expect(pages).not.toContain('openstreetmap.org/?mlat');
    expect(pages).not.toMatch(/ text-sm focus:border-brand-primary/);
  });
  it("self-hosts pinned official assets and loads only the core module", () => {
    const html = layout({ title: "Peta", active: "home" }, "<p>Content</p>");
    expect(html).toContain('/vendor/basecoat/1.0.2/basecoat.cdn.min.css');
    expect(html).toContain('/vendor/basecoat/1.0.2/basecoat.min.js');
    expect(html).not.toContain('drawer.min.js');
    expect(html).not.toContain('all.min.js');
    expect(html).toContain('<script src="/ui.js" defer');
    expect(html).toContain('id="page-shell"');
    expect(html).toContain('hx-select="#page-shell"');
  });
  it("names the running build in the footer of every page, Masuk included", () => {
    // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    // Vitest bundles without --define, so the commit reads "dev" here.
    for (const html of [homePage(), loginPage(), adminQueuePage([])]) {
      expect(html).toContain(`TambalBan Web versi ${version} (dev)`);
    }
  });
  it("sets the legacy layer order before official CSS and applies brand overrides afterwards", () => {
    const html = homePage();
    expect(html.indexOf('@layer theme, base, legacy, components, utilities;')).toBeGreaterThan(-1);
    expect(html.indexOf('@layer theme, base, legacy, components, utilities;')).toBeLessThan(html.indexOf('/vendor/basecoat/1.0.2/basecoat.cdn.min.css'));
    expect(html.indexOf('/vendor/basecoat/1.0.2/basecoat.cdn.min.css')).toBeLessThan(html.indexOf('/tailwind.css'));
  });
  it("uses escaped Basecoat fields with hint association and preserves JSON form contracts", () => {
    const html = field('email', 'Email <x>', '\"<script>', { required: true, hint: 'Petunjuk', autocomplete: 'email' });
    expect(html).toContain('class="input"');
    expect(html).toContain('aria-describedby="email-hint"');
    expect(html).toContain('id="email-hint"');
    expect(html).toContain('&lt;script&gt;');
    expect(checkbox('car_tyres', 'Ban mobil', false)).toContain('class="checkbox"');
    expect(errorToast('<script>')).toContain('role="alert"');
    for (const [render, route] of [[loginPage(), '/api/auth/login'], [registerPage(), '/api/auth/register'], [submitPage('local@example.test'), '/api/submissions']] as const) {
      expect(render).toContain(`hx-post="${route}"`);
      expect(render).toContain('hx-ext="json-enc"');
      expect(render).toContain('hx-target="#toast"');
    }
  });
  it("renders a map screen with one yellow button, a named search field and no availability claims", () => {
    const html = homePage();
    expect(html).toContain('class="discovery" data-view="intro"');
    expect(html).toContain('id="map" data-map="discovery"');
    expect(html).toContain('aria-label="Cari nama bengkel, alamat, atau kota"');
    expect(html).toContain('action="/daftar"'); // searching still works without JavaScript
    expect(html).toContain('data-action="locate"');
    expect(html).toContain('data-action="retry-map"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('data-city="Semarang"');
    expect(html.match(/data-variant="primary"/g)).toHaveLength(1);
    expect(html).not.toContain('Tambah lokasi bengkel');
    expect(html).not.toContain('Buka sekarang');
    expect(html).not.toContain('const map=');
  });
  it("prefills the workshop name asked for from the map search, escaped", () => {
    expect(submitPage("warga@example.test", false, undefined, 'Ban "Pak" <Slamet>')).toContain('value="Ban &quot;Pak&quot; &lt;Slamet&gt;"');
  });
  it("leaves moderation routes and existing filtering/selection surfaces intact", () => {
    const queue = adminQueuePage([submission], { selecting: true });
    expect(queue).toContain('id="queue"');
    expect(queue).toContain('id="bulk-bar"');
    expect(adminAllDataPage([], {})).toContain('hx-get="/api/admin/workshops"');
    expect(submitPage('local@example.test')).toContain('id="pick" data-map="drop"');
    expect(submitPage(null)).not.toContain('data-map="drop"');
  });
  it("asks for a workshop in two steps: the pin, then the photo and details, only the name required", () => {
    const html = submitPage('local@example.test');
    const at = (part: string) => { const index = html.indexOf(part); expect(index, part).toBeGreaterThan(-1); return index; };
    expect(at('id="pick"')).toBeGreaterThan(at('<form class="add-data"')); // the form is not the map's parent
    expect(at('id="photo"')).toBeLessThan(at('id="name"'));
    expect(at('id="name"')).toBeLessThan(at('name="phone_is_whatsapp"'));
    for (const id of ["lat", "lon", "city", "district", "province", "image_url"]) expect(html).toContain(`<input type="hidden" id="${id}" name="${id}" />`);
    expect(html.match(/<input[^>]* required/g)).toHaveLength(1);
    expect(html).toContain('name="hp_company"');
    expect(html).toContain('hx-disabled-elt="find button[type=submit]"'); // not the "Ubah" button
  });
  it("renders the actual pagination limit and starting offset for the client", () => {
    const html = adminAllDataPage([], { limit: 20, offset: 40 });
    expect(html).toContain('name="limit" value="20"');
    expect(html).toContain('data-offset="40" data-limit="20"');
  });
  it("synchronizes admin filter controls to one replacement request owner", () => {
    expect(adminAllDataPage([], {})).toContain('hx-sync="closest form:replace"');
  });
});

// A deliberately small DOM/Leaflet boundary fake exercises the actual client script.
// Browser focus, CSS, native dialog and real Leaflet are verified separately in Edge.
// TODO: replace permissive VM-only fake shapes with typed DOM/Leaflet interfaces.
function clientHarness(opts: { navigator?: unknown; reducedMotion?: boolean; installed?: boolean; storage?: unknown; observer?: unknown } = {}) {
  const listeners = new Map<string, Array<(event: any) => void>>();
  const nodes = new Map<string, any>();
  const windowListeners = new Map<string, Array<(event: any) => void>>();
  const state = { created: 0, removed: 0, resized: 0, basecoat: [] as unknown[], requests: [] as any[], move: () => {}, center: [] as number[], zoom: 13 };
  const node = (id: string): any => ({ id, dataset: {} as Record<string, string>, isConnected: true, children: [], value: '', textContent: '', hidden: false,
    classList: ((names: Set<string>) => ({ toggle(name: string, on?: boolean) { if (on ?? !names.has(name)) names.add(name); else names.delete(name); }, add(name: string) { names.add(name); }, remove(name: string) { names.delete(name); }, contains(name: string) { return names.has(name); } }))(new Set()), setAttribute() {}, removeAttribute() {}, replaceChildren() { this.children = []; },
    querySelectorAll() { return []; }, querySelector() { return null; }, removeEventListener() {},
    listeners: {} as Record<string, Array<(event: any) => void>>, addEventListener(name: string, cb: any) { (this.listeners[name] ||= []).push(cb); },
    contains(other: any) { return other === this; }, append() {}, matches() { return false; }, getBoundingClientRect() { return { width: 800, height: 500 }; },
  });
  ['count', 'map-hint', 'results-list', 'q', 'location-status', 'map-status', 'retry-map', 'suggest', 'suggest-note', 'suggest-status', 'search-clear', 'where-retry', 'where-retry-label', 'distance-note'].forEach(id => nodes.set(id, node(id)));
  const groups = new Map<string, any[]>();
  const maps: any[] = [];
  const formFields: any[] = [];
  const forms = new Map<string, any>();
  const document: any = { readyState: 'complete', body: node('body'), documentElement: node('html'),
    addEventListener(name: string, cb: any) { listeners.set(name, [...(listeners.get(name) || []), cb]); },
    getElementById(id: string) { return nodes.get(id) || null; },
    querySelector(selector: string) { return selector === '[data-map]' ? maps[0] || null : forms.get(selector) || null; },
    querySelectorAll(selector: string) { return selector === '[data-map]' ? maps : selector === 'input, textarea, select' ? formFields : groups.get(selector) || []; },
    createElement(tag: string) { return node(tag); },
  };
  // Like Leaflet, a size change fires moveend; state.move() is the driver panning.
  const leafletMap = { setView(at: number[]) { state.center = at; return this; }, on(name: string, cb: () => void) { if (name === 'moveend') state.move = cb; return this; }, off() { return this; },
    getBounds() { return { getSouth: () => -10, getNorth: () => 5, getWest: () => 96, getEast: () => 140 }; },
    invalidateSize() { state.resized++; state.move(); }, remove() { state.removed++; }, stop() {}, getZoom() { return state.zoom; }, getCenter() { return { lat: state.center[0], lng: state.center[1] }; }, setZoom() {}, removeLayer() {},
  };
  const L = { map() { state.created++; return leafletMap; }, tileLayer() { return { addTo() { return { on() {} }; } }; },
    layerGroup() { return { addTo() { return this; }, clearLayers() {} }; },
    marker() { return { addTo() { return this; }, bindPopup() { return this; }, on() { return this; } }; },
  };
  const fetch = (url: string, opts: any) => new Promise<any>((resolve, reject) => state.requests.push({ url, opts, resolve, reject }));
  const window: any = { L, document, basecoat: { initAll(opts: any) { state.basecoat.push(opts); } },
    matchMedia: (query: string) => ({ matches: query.includes('reduced-motion') ? opts.reducedMotion ?? true : query.includes('display-mode') ? opts.installed ?? false : true }), localStorage: opts.storage, location: { search: '', pathname: '/', href: 'http://localhost/' },
    addEventListener(name: string, cb: any) { windowListeners.set(name, [...(windowListeners.get(name) || []), cb]); },
    history: { state: null as any, backs: 0, pushState(next: unknown) { this.state = next; }, replaceState(next: unknown) { this.state = next; }, back() { this.backs++; } },
    setTimeout, clearTimeout, requestAnimationFrame: (fn: any) => { fn(); return 1; }, cancelAnimationFrame() {},
  };
  // @ts-expect-error import.meta.url exists in Vitest's Node ESM runtime, not the Worker type library.
  runInNewContext(readFileSync(new URL('../../public/ui.js', import.meta.url), 'utf8'), {
    window, document, navigator: opts.navigator ?? {}, fetch, AbortController, URLSearchParams, URL, console,
    FormData: class { constructor(private form: any = { values: {} }) {} append(name: string, value: unknown) { this.form.values[name] = value; } [Symbol.iterator]() { return Object.entries(this.form.values)[Symbol.iterator](); } },
    setTimeout, clearTimeout, queueMicrotask, requestAnimationFrame: window.requestAnimationFrame,
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: opts.observer,
  });
  const popstate = (state: unknown) => {
    let stopped = false;
    for (const cb of windowListeners.get('popstate') || []) cb({ state, stopImmediatePropagation() { stopped = true; } });
    return stopped;
  };
  return { state, nodes, maps, formFields, forms, groups, window, node, popstate, event(name: string, detail: any, extra: object = {}) { for (const cb of listeners.get(name) || []) cb({ detail, target: detail?.elt || document.body, preventDefault() {}, stopPropagation() {}, ...extra }); } };
}

describe("swap/history/Leaflet lifecycle", () => {
  it("says so when an in-app page load fails, since the old page stays", () => {
    const h = clientHarness();
    const toast = h.node('toast') as { innerHTML?: string };
    h.nodes.set('toast', toast);
    h.event('htmx:responseError', { target: { id: 'data-list' } });
    expect(toast.innerHTML).toBeUndefined();
    h.event('htmx:responseError', { target: { id: 'page-shell' } });
    expect(toast.innerHTML).toContain('Halaman tidak bisa dimuat');
    h.window.TambalBanUI.dispose();
  });
  it("uploads a contributor photo even when no Leaflet picker exists", async () => {
    const h = clientHarness();
    const form = { ...h.node('submission'), elements: [] };
    h.forms.set('form[hx-post="/api/submissions"]', form);
    const image = h.node('image_url'); const status = h.node('photo-status');
    h.nodes.set('image_url', image); h.nodes.set('photo-status', status);
    h.event('change', { elt: { id: 'photo', files: [{ name: 'qa.png' }], isConnected: true, closest() { return form; }, matches() { return false; } } });
    expect(h.state.requests).toHaveLength(1);
    expect(h.state.requests[0].url).toBe('/api/upload');
    h.state.requests[0].resolve({ ok: true, json: async () => ({ url: '/images/workshops/qa.webp' }) });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(image.value).toBe('/images/workshops/qa.webp'); expect(status.textContent).toBe('Foto diunggah.');
    h.window.TambalBanUI.dispose();
  });
  it("uploads the photo of a suggested change too, and holds that form until it is up", async () => {
    const h = clientHarness();
    const form = { ...h.node('change-form'), elements: [], matches: () => false, closest: () => null }; // not the add form
    const image = h.node('image_url'); const status = h.node('photo-status'); const toast = h.node('toast');
    h.nodes.set('image_url', image); h.nodes.set('photo-status', status); h.nodes.set('toast', toast);
    h.event('change', { elt: { id: 'photo', files: [{ name: 'qa.png' }], isConnected: true, closest() { return form; }, matches() { return false; } } });
    expect(h.state.requests.map((r: { url: string }) => r.url)).toEqual(['/api/upload']);
    let held = false;
    h.event('htmx:beforeRequest', { elt: form, xhr: {} }, { preventDefault: () => { held = true; } });
    expect(held).toBe(true);
    expect(toast.innerHTML).toContain('Foto masih diunggah');
    h.state.requests[0].resolve({ ok: true, json: async () => ({ url: '/images/workshops/qa.webp' }) });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(image.value).toBe('/images/workshops/qa.webp');
    h.window.TambalBanUI.dispose();
  });
  function paginationHarness() {
    const h = clientHarness();
    const list = h.node('data-list'); list.dataset.limit = '20';
    list.querySelectorAll = () => Array.from({ length: 20 }, () => h.node('row')) as never[];
    const button = { ...h.node('load-more'), disabled: false, dataset: { action: 'load-more' } };
    const form = { values: { search: 'initial', filter: '', source: '', limit: '20' }, closest() { return this; } };
    h.nodes.set('data-list', list); h.nodes.set('load-more', button);
    h.forms.set('form[hx-target="#data-list"]', form); h.window.TambalBanUI.init();
    const click = () => h.event('click', { elt: { closest(selector: string) { return selector === '[data-action]' ? button : null; } } });
    return { h, form, click };
  }
  it("keeps pagination on the query that produced the displayed list", () => {
    const { h, form, click } = paginationHarness();
    form.values.search = 'unsubmitted'; click();
    expect(h.state.requests).toHaveLength(1);
    expect(h.state.requests[0].url).toContain('search=initial');
    expect(h.state.requests[0].url).not.toContain('unsubmitted');
    h.window.TambalBanUI.dispose();
  });
  it("does not paginate while a replacement filter request is pending", () => {
    const { h, form, click } = paginationHarness();
    h.event('htmx:beforeRequest', { elt: form, xhr: {} }); click();
    expect(h.state.requests).toHaveLength(0);
    h.window.TambalBanUI.dispose();
  });
  it("does not normalize or rewrite manual coordinates while typing", () => {
    const h = clientHarness();
    const container = h.node('pick'); container.dataset.map = 'picker'; h.maps.push(container);
    const lat = h.node('lat'); const lon = h.node('lon');
    h.nodes.set('lat', lat); h.nodes.set('lon', lon);
    h.window.TambalBanUI.init();
    lat.value = '-1'; lon.value = '106';
    h.event('input', { elt: lat });
    expect(lat.value).toBe('-1'); expect(lon.value).toBe('106');
    h.window.TambalBanUI.dispose();
  });
  it("serializes noncredential draft/search state before caching HTML, never passwords or tokens", () => {
    const h = clientHarness();
    const search: any = { tagName: 'INPUT', type: 'search', name: 'search', value: 'Bandung', defaultValue: '' };
    const image: any = { tagName: 'INPUT', type: 'hidden', name: 'image_url', value: '/images/workshops/qa.webp', defaultValue: '' };
    const check: any = { tagName: 'INPUT', type: 'checkbox', name: 'tubeless_repair', checked: true, defaultChecked: false };
    const password: any = { tagName: 'INPUT', type: 'text', name: 'password', value: 'must-not-cache', defaultValue: '' };
    const token: any = { tagName: 'INPUT', type: 'hidden', name: 'access_token', value: 'must-not-cache', defaultValue: '' };
    h.formFields.push(search, image, check, password, token);
    h.event('htmx:beforeHistorySave', {});
    expect(search.defaultValue).toBe('Bandung'); expect(image.defaultValue).toBe('/images/workshops/qa.webp'); expect(check.defaultChecked).toBe(true);
    expect(password.defaultValue).toBe(''); expect(token.defaultValue).toBe('');
    h.window.TambalBanUI.dispose();
  });
  it("omits empty optional enum filters from the actual admin HTMX request", () => {
    const h = clientHarness();
    const parameters: any = { search: '', filter: '', source: '', limit: '20' };
    h.event('htmx:configRequest', { path: '/api/admin/workshops', parameters });
    expect(parameters).toEqual({ limit: '20' });
    const active: any = { search: 'Bandung', filter: 'tanpa-foto', source: 'user' };
    h.event('htmx:configRequest', { path: '/api/admin/workshops', parameters: active });
    expect(active).toEqual({ search: 'Bandung', filter: 'tanpa-foto', source: 'user' });
    h.window.TambalBanUI.dispose();
  });
  it("is idempotent for preserved maps and unrelated fragment swaps", () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.window.TambalBanUI.init(); h.window.TambalBanUI.init();
    h.event('htmx:beforeSwap', { target: h.node('toast'), shouldSwap: true });
    h.event('htmx:afterSettle', {});
    expect(h.state.created).toBe(1);
    expect(h.state.removed).toBe(0);
    expect(h.state.resized).toBeGreaterThan(0);
    h.window.TambalBanUI.dispose();
  });
  it("destroys only replaced maps and forces Basecoat reinitialization on history restoration", () => {
    const h = clientHarness();
    const old = h.node('map'); old.dataset.map = 'discovery'; h.maps.push(old);
    h.window.TambalBanUI.init();
    h.event('htmx:beforeSwap', { target: old, shouldSwap: true });
    const next = h.node('map'); next.dataset.map = 'discovery'; h.maps.splice(0, 1, next); old.isConnected = false;
    h.event('htmx:historyRestore', {});
    expect(h.state.removed).toBe(1);
    expect(h.state.created).toBe(2);
    expect(h.state.basecoat).toContainEqual({ force: true });
    h.window.TambalBanUI.dispose();
  });
  it("aborts old searches and ignores out-of-order responses, including ignored aborts", async () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.window.TambalBanUI.init();
    const first = h.state.requests[0];
    h.nodes.get('q').value = 'Bandung';
    h.window.TambalBanUI.refresh();
    const second = h.state.requests[1];
    expect(first.opts.signal.aborted).toBe(true);
    second.resolve({ ok: true, json: async () => [] });
    await new Promise(resolve => setTimeout(resolve, 0));
    first.resolve({ ok: true, json: async () => [{ id: 'stale', name: 'Old response', lat: -6, lon: 106 }] });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(h.nodes.get('count').textContent).toBe('0 bengkel di area peta');
    expect(h.nodes.get('map-hint').textContent).toContain('Belum ada');
    h.window.TambalBanUI.dispose();
  });
  it("checks HTTP status and exposes an explicit retry without discarding data silently", async () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.window.TambalBanUI.init();
    h.state.requests[0].resolve({ ok: false, status: 502, json: async () => ({ error: 'bad' }) });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(h.nodes.get('map-hint').textContent).toContain('Gagal');
    expect(h.nodes.get('retry-map').hidden).toBe(false);
    h.window.TambalBanUI.dispose();
  });
  it("cleans map DOM before history serialization then remounts a still-connected container", async () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.window.TambalBanUI.init();
    h.event('htmx:beforeHistorySave', {});
    expect(h.state.removed).toBe(1);
    expect(container.children).toEqual([]);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(h.state.created).toBe(2);
    expect(h.state.basecoat).toContainEqual({ force: true });
    h.window.TambalBanUI.dispose();
  });
  it("escapes actual workshop results and rejects unsafe website schemes", async () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.window.TambalBanUI.init();
    h.state.requests[0].resolve({ ok: true, json: async () => [{ id: 'quote\"id', name: '<script>alert(1)</script>', address: '\"<img>', lat: -6, lon: 106, website: 'javascript:alert(1)' }] });
    await new Promise(resolve => setTimeout(resolve, 0));
    const html = h.nodes.get('results-list').innerHTML;
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('data-workshop-id="quote&quot;id"');
    expect(html).toContain('href="https://www.google.com/maps/dir/?api=1&destination=-6,106"');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
    h.window.TambalBanUI.dispose();
  });
  it("puts the ad the server sent after the third result", async () => {
    const h = clientHarness();
    const container = h.node('map'); container.dataset.map = 'discovery'; h.maps.push(container);
    h.nodes.set('ad-row', Object.assign(h.node('ad-row'), { innerHTML: '<li class="ad-slot">Iklan</li>' }));
    h.window.TambalBanUI.init();
    h.state.requests[0].resolve({ ok: true, json: async () => [1, 2, 3, 4].map(id => ({ id: `w${id}`, name: `Ban ${id}`, lat: -6, lon: 106 })) });
    await new Promise(resolve => setTimeout(resolve, 0));
    const items = h.nodes.get('results-list').innerHTML.match(/<li [^>]*>/g) as string[];
    expect(items.map(item => item.includes('ad-slot'))).toEqual([false, false, false, true, false]);
    h.window.TambalBanUI.dispose();
  });
});

describe("map screen", () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const workshops = [
    { id: "a", name: "Tambal Ban Patanjung", lat: -6.262, lon: 106.79, address: "Jl. Radio Dalam Raya" },
    { id: "b", name: "Andala <Ban>", lat: -6.26, lon: 106.79, address: null },
    { id: "c", name: "Ottoban", lat: -6.18, lon: 106.79, address: "Tanjung Duren Raya" },
    { id: "d", name: "JK Wheel", lat: -6.251, lon: 106.79, address: null },
    { id: "e", name: "Revo Wheels", lat: -6.3, lon: 106.79, address: null },
  ];
  function mapScreen(opts: Parameters<typeof clientHarness>[0] = {}) {
    const h = clientHarness(opts);
    const root = h.node("discovery"); root.dataset.view = "intro"; h.forms.set(".discovery", root);
    const container = h.node("map"); container.dataset.map = "discovery"; h.maps.push(container);
    h.window.TambalBanUI.init();
    const click = (action: string, dataset: Record<string, string> = {}) => h.event("click", { elt: { closest: (selector: string) => selector === "[data-action]" ? { dataset: { action, ...dataset }, closest: () => null } : null } });
    const type = (value: string) => { const q = h.nodes.get("q"); q.value = value; h.event("input", { elt: q }); };
    const answer = async (rows: unknown) => { h.state.requests.at(-1).resolve({ ok: true, json: async () => rows }); await tick(); };
    const html = (id: string) => h.nodes.get(id).innerHTML as string;
    return { h, root, click, type, answer, html };
  }

  it("suggests by name or address and asks the geocoder only when pressed", async () => {
    const { h, click, type, answer, html } = mapScreen();
    type("jalan radio");
    expect(h.state.requests.at(-1).url).toBe("/api/workshops");
    await answer(workshops);
    expect(html("suggest")).toContain("Tambal Ban Patanjung");
    expect(html("suggest")).not.toContain("Ottoban");
    expect(html("suggest")).toContain("Cari “jalan radio” sebagai alamat atau kota");
    expect(h.state.requests.some(request => request.url.startsWith("/api/geocode"))).toBe(false);
    click("search-place");
    expect(h.state.requests.at(-1).url).toBe("/api/geocode?q=jalan+radio");
    h.state.requests.at(-1).resolve({ ok: false, status: 429 }); await tick();
    expect(h.nodes.get("suggest-note").textContent).toContain("Terlalu banyak");
    h.window.TambalBanUI.dispose();
  });

  it("escapes and marks a match, and offers to add what is not listed", async () => {
    const { h, type, answer, html } = mapScreen();
    type("ban"); await answer(workshops);
    expect(html("suggest")).toContain("Andala &lt;<mark>Ban</mark>&gt;");
    const requests = h.state.requests.length;
    type("Ban Pak Slamet"); await tick();
    expect(h.state.requests).toHaveLength(requests); // the list is fetched once
    expect(html("suggest")).toContain("Belum tercatat");
    expect(html("suggest")).toContain('href="/submit?name=Ban%20Pak%20Slamet"');
    h.window.TambalBanUI.dispose();
  });

  it.each([
    [1, "prompt", "tidak bisa dipakai", "Izinkan lokasi"],
    [1, "denied", "diblokir", ""],
    [1, undefined, "diblokir", ""], // no Permissions API
    [3, "granted", "tidak ditemukan", "Coba cari lokasi lagi"],
  ])("explains location error %s with permission %s and offers only a button that can work", async (code, permission, message, button) => {
    const navigator = {
      geolocation: { getCurrentPosition: (_ok: unknown, fail: (error: { code: number }) => void) => fail({ code }) },
      permissions: permission ? { query: async () => ({ state: permission }) } : undefined,
    };
    const { h, root, click, html } = mapScreen({ navigator });
    click("locate"); await tick();
    expect(root.dataset.view).toBe("where");
    expect(html("location-status")).toContain(message);
    expect(h.nodes.get("where-retry").hidden).toBe(!button);
    expect(h.nodes.get("where-retry-label").textContent).toBe(button);
    h.window.TambalBanUI.dispose();
  });

  it("lists the closest first after locating, and measures from a city when one is picked", async () => {
    const navigator = { geolocation: { getCurrentPosition: (ok: (position: unknown) => void) => ok({ coords: { latitude: -6.250149, longitude: 106.790381 } }) } };
    const { h, root, click, answer, html } = mapScreen({ navigator });
    const loaded = () => new Promise(resolve => setTimeout(resolve, 300)); // reloads wait 250 ms
    click("locate");
    expect(root.dataset.view).toBe("results");
    expect(h.state.center).toEqual([-6.25, 106.79]); // only ~100 m leaves the device
    await loaded(); await answer(workshops);
    expect(h.nodes.get("count").textContent).toBe("5 bengkel di dekatmu");
    expect(h.nodes.get("distance-note").textContent).toBe("Garis lurus");
    expect(html("results-list").indexOf("JK Wheel")).toBeLessThan(html("results-list").indexOf("Andala"));
    click("city", { city: "Jakarta", lat: "-6.1754", lon: "106.8272" });
    await loaded(); await answer(workshops);
    expect(h.nodes.get("count").textContent).toBe("5 bengkel di sekitar Jakarta");
    expect(h.nodes.get("distance-note").textContent).toBe("Garis lurus dari pusat Jakarta");
    expect(h.state.requests.some(request => request.url.startsWith("/api/geocode"))).toBe(false);
    h.window.TambalBanUI.dispose();
  });

  it("takes the whole phone screen on tap or typing, but not when merely tabbed to", () => {
    const { h, root, click } = mapScreen();
    const behind = h.node("behind") as { inert?: boolean };
    h.groups.set(".discovery .panel-head, .discovery .panel-body, .discovery .map-panel, .bottom-nav", [behind]);
    h.event("focusin", { elt: h.nodes.get("q") });
    expect(root.classList.contains("is-searching")).toBe(false);
    expect(behind.inert).toBeFalsy();
    h.event("click", { elt: h.nodes.get("q") });
    expect(root.classList.contains("is-searching")).toBe(true);
    expect(behind.inert).toBe(true);
    click("search-close");
    expect(root.classList.contains("is-searching")).toBe(false);
    expect(behind.inert).toBe(false);
    h.window.TambalBanUI.dispose();
  });

  it("reloads when the map is moved, not when only its size changes", () => {
    vi.useFakeTimers();
    try {
      const { h } = mapScreen();
      expect(h.state.requests).toHaveLength(1);
      h.window.TambalBanUI.init(); // resizes the live map
      vi.advanceTimersByTime(1000);
      expect(h.state.requests).toHaveLength(1);
      h.state.move();
      vi.advanceTimersByTime(300);
      expect(h.state.requests).toHaveLength(2);
      h.window.TambalBanUI.dispose();
    } finally { vi.useRealTimers(); }
  });

  it("types example searches into the idle field and stops when it is focused", () => {
    vi.useFakeTimers();
    try {
      const h = clientHarness({ reducedMotion: false });
      const q = h.nodes.get("q");
      vi.advanceTimersByTime(1600);
      expect(q.placeholder).toBe("Cari T");
      vi.advanceTimersByTime(80 * 19);
      expect(q.placeholder).toBe("Cari Tambal Ban Patanjung");
      vi.advanceTimersByTime(1600);
      expect(q.placeholder).toBe("Cari J");
      h.event("focusin", { elt: q });
      vi.advanceTimersByTime(10_000);
      expect(q.placeholder).toBe("Nama, alamat, atau kota");
      h.window.TambalBanUI.dispose();
    } finally { vi.useRealTimers(); }
  });
});

describe("installable web frame", () => {
  const tabs = (html: string) => /<nav class="bottom-nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  const workshop = { ...submission, verified: true };
  const user = { email: "warga@example.test", full_name: null, username: null };

  it("gives phones three tabs inside the swapped shell, with the current one marked", () => {
    for (const [html, current] of [[homePage(), "/"], [daftarPage({}, null, { email: null, admin: false }), "/daftar"], [profilPage(user, false), "/profil"]] as const) {
      const nav = tabs(html);
      expect(nav).toContain('aria-label="Navigasi utama"');
      expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/", "/daftar", "/profil"]);
      expect(nav.match(/aria-current="page"/g)).toHaveLength(1);
      expect(nav).toContain(`href="${current}" class="tab" aria-current="page"`);
      expect(html.indexOf('id="page-shell"')).toBeLessThan(html.indexOf('class="bottom-nav"'));
      expect(html).toContain("viewport-fit=cover");
    }
  });
  it("drops the tabs for a back button on detail, add, sign-in and register", () => {
    const pages = [workshopDetailPage(workshop), workshopDetailPage(null), submitPage(null), submitPage("warga@example.test"), loginPage(), registerPage()];
    for (const html of pages) {
      expect(tabs(html)).toBe("");
      expect(html).toContain('class="page-back"');
      expect(html).toContain('data-action="back"');
    }
    expect(workshopDetailPage(workshop)).toContain('class="contact-links aksi action-bar"');
    expect(submitPage("warga@example.test")).toContain('<div class="action-bar">');
  });
  it("keeps a desktop header with the Play badge, and admin links only for admins", () => {
    const header = (html: string) => /<header class="site-header public-header">[\s\S]*?<\/header>/.exec(html)![0];
    const guest = header(homePage());
    expect(guest).toContain("https://play.google.com/store/apps/details?id=com.tambal_ban");
    expect(guest).toContain('alt="Dapatkan di Google Play"');
    expect(guest).toContain(">Masuk</a>");
    expect(guest).not.toContain(">Keluar</a>");
    expect(header(homePage({ email: "warga@example.test", admin: false }))).toContain(">Profil</a>");
    expect(homePage()).not.toContain('href="/admin"');
    const admin = homePage({ email: null, admin: true });
    expect(header(admin)).toContain(">Admin</a>");
    expect(admin).toContain(">Halaman admin</a>");
  });
  it("shows the account, the app link and Keluar on Profil", () => {
    const html = profilPage({ email: "warga@example.test", full_name: "<Budi>", username: null }, false);
    expect(html).toContain("&lt;Budi&gt;");
    expect(html).toContain('aria-hidden="true">&lt;</span>');
    expect(html).toContain('href="/api/auth/logout" hx-boost="false"');
    expect(html).toContain("Aplikasi Android");
    expect(html).toMatch(/<main[^>]*hx-history="false"/);
  });
  it("keeps the offline page free of network scripts", () => {
    expect(offlinePage()).not.toContain("<script");
    expect(offlinePage()).toContain("Coba lagi");
  });
  it("sends Profil visitors back to Profil after signing in, and only there", () => {
    expect(loginPage(undefined, undefined, "/profil")).toContain('name="next" value="/profil"');
    expect(loginPage(undefined, undefined, "/profil")).toContain('href="/register?next=/profil"');
    expect(loginPage()).not.toContain('name="next"');
  });
});

describe("list page", () => {
  const session = { email: null, admin: false };
  const base = { ...submission, verified: true, image_url: null };

  it("renders rows that say only what is known, with no empty photo box", () => {
    const bare = { ...base, name: "<img src=x>", address: null, city: null };
    const photo = { ...base, image_url: "/images/workshops/a.webp" };
    const foreign = { ...base, image_url: "https://evil.example/x.jpg" };
    const html = daftarPage({ q: '"><b>' }, { rows: [bare, photo, foreign], more: true }, session);
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain('value="&quot;&gt;&lt;b&gt;"');
    expect(html).toContain("Menampilkan 3 pertama");
    expect(html).not.toContain("Belum ada data");
    expect(html.match(/<img src="\/images\/workshops\/a\.webp" alt="" width="80" height="72" loading="lazy"/g)).toHaveLength(1);
    expect(html).not.toContain("evil.example");
    expect(html).toContain("sebagai alamat atau kota");
    expect(html).toContain('<a class="fab" href="/submit" aria-label="Tambah bengkel"');
    expect(html).toContain("Ada yang belum tercatat?");
    expect(html).not.toContain('class="patok"'); // no point was given
  });
  it("leaves the distance for the browser to measure when it has a point", () => {
    const html = daftarResults({ near: [-6.244, 106.799] }, { rows: [base], more: false });
    expect(html).toContain("data-near");
    expect(html).not.toContain("data-more");
    expect(html).toContain('<li data-lat="-6.25" data-lon="106.79">');
    expect(html).toContain('<span class="patok"></span>');
    expect(html).toContain("Jarak garis lurus.");
  });
  it("asks for a place or a position before listing anything, with one yellow button", () => {
    const html = daftarPage({}, null, session);
    expect(html).toContain("Cari kota atau nama bengkel, atau aktifkan lokasi");
    expect(html.match(/data-variant="primary"/g)).toHaveLength(1);
    expect(html).toContain('data-city="Surabaya"');
    expect(html).toMatch(/<form class="daftar-filters"[^>]* hidden>/);
    expect(html).not.toContain("<li data-lat");
  });
  it("marks the filters that are on and lets each be switched without JavaScript", () => {
    const html = daftarPage({ q: "ban", phone: true }, { rows: [], more: false }, session);
    expect(html).toContain('value="" aria-pressed="true" data-filter="telepon"');
    expect(html).toContain('value="telepon,jam" aria-pressed="false" data-filter="jam"');
    expect(html).toContain("Matikan filter");
    expect(html).not.toMatch(/<form class="daftar-filters"[^>]* hidden>/);
  });
  it("says so and offers a reload when the database fails, and prefills a name that was not found", () => {
    const html = daftarPage({ q: "zzz" }, "failed", session);
    expect(html).toContain("Daftar tidak bisa dimuat");
    expect(html).toContain('href="/daftar?q=zzz">Coba lagi</a>');
    expect(daftarPage({ q: "zzz" }, { rows: [], more: false }, session)).toContain('href="/submit?name=zzz"');
  });
});

describe("workshop page", () => {
  const bare = { ...submission, verified: true, source: "osm", image_url: null, phone: null, address: null, city: null, opening_hours: null, motorcycle_tyres: false, tubeless_repair: false };

  it("shows only what is filled, then names the gaps once", () => {
    const html = workshopDetailPage(bare);
    expect(html).toContain("<strong>Data terisi 0 dari 6.</strong> Belum ada data: alamat, telepon, WhatsApp, jam buka, layanan, dan foto.");
    expect(html).not.toContain("<dl");
    expect(html).toContain("Sumber: OpenStreetMap");
    expect(html).toContain('<a href="/" class="nav-link" aria-current="true"');
    expect(html).not.toContain('class="bottom-nav"');
    expect(html).toMatch(/<a class="contact-link utama"[^>]*maps\/dir[^>]*>(<svg[\s\S]*?<\/svg>)?Tunjukkan rute<\/a>/);
    expect(html).not.toContain("tel:");
    // F5: the design's two ways in. Reporting a closed workshop or a wrong pin is a later kind of request.
    expect(html).toMatch(/Belum ada data[\s\S]*<a class="btn suggest-link" data-variant="outline" href="\/workshops\/[^"]+\/usul"[^>]*>Bantu lengkapi<\/a><\/div>/);
    // "Tambah foto" sits on the map on a phone and in the column on a wide screen; CSS shows one of the two.
    expect(html).toMatch(/<a class="map-photo-link" href="\/workshops\/[^"]+\/usul#foto"/);
    expect(html).toMatch(/Bantu lengkapi<\/a><\/div>\s*<a class="btn add-photo" data-variant="outline" href="\/workshops\/[^"]+\/usul#foto"/);
    expect(html).not.toContain("Laporkan");
  });
  it("makes Telepon the one yellow action, with WhatsApp in international form", () => {
    const html = workshopDetailPage({ ...bare, source: "user", phone: "0812 3456", whatsapp: "0813-999", address: "Jalan Radio Dalam", city: "Jakarta Selatan", opening_hours: "24 jam", motorcycle_tyres: true });
    expect(html.match(/class="contact-link utama"/g)).toHaveLength(1);
    expect(html).toContain('<a class="contact-link utama" href="tel:0812 3456">');
    expect(html).toContain('href="https://wa.me/62813999"');
    expect(html).toContain("Rute</a>");
    expect(html).not.toContain("Tunjukkan rute");
    expect(html).toContain("<dt>Alamat</dt><dd>Jalan Radio Dalam, Jakarta Selatan<button");
    expect(html).toContain("Sumber: kontributor");
    expect(html).toContain("<strong>Data terisi 5 dari 6.</strong> Belum ada data: foto.");
  });
  it("puts a stored photo on top, ignores a foreign one and keeps a map either way", () => {
    const photo = workshopDetailPage({ ...bare, image_url: "/images/workshops/a.webp" });
    expect(photo).toContain('class="detail-page has-photo"');
    expect(photo).toContain('data-map="detail"');
    expect(workshopDetailPage({ ...bare, image_url: "https://evil.example/x.jpg" })).not.toContain('<img src="https://evil');
    expect(workshopDetailPage(bare)).toContain('class="detail-page" data-lat="-6.25"');
  });
  it("names a photo in JSON-LD only when the page may show it, as a full address", () => {
    const image = (image_url: string) => workshopDetailPage({ ...bare, image_url }).match(/"image":"([^"]*)"/)?.[1];
    expect(image("/images/workshops/a.webp")).toBe("https://tambalban.dpdns.org/images/workshops/a.webp");
    expect(image("https://evil.example/x.jpg")).toBeUndefined();
  });
  it("offers to copy a street address, hidden until the script can do it", () => {
    const html = workshopDetailPage({ ...bare, address: 'Jalan "Radio" Dalam', city: "Jakarta Selatan" });
    expect(html).toContain('data-action="copy-address" data-address="Jalan &quot;Radio&quot; Dalam, Jakarta Selatan" hidden>Salin alamat</button>');
    // An area alone is not an address worth copying.
    expect(workshopDetailPage({ ...bare, city: "Jakarta Selatan" })).not.toContain("copy-address");
  });
  it("shows how much of the six details is filled, with a bar only for the eyes", () => {
    const full = workshopDetailPage({ ...bare, address: "Jalan Radio Dalam", phone: "0812", whatsapp: "0813", opening_hours: "24 jam", motorcycle_tyres: true, image_url: "/images/workshops/a.webp" });
    expect(full).toContain('<div class="detail-missing is-complete"><p><strong>Data terisi 6 dari 6.</strong></p><progress max="6" value="6" aria-hidden="true"></progress><a class="btn suggest-link"');
    expect(full).toMatch(/>Usulkan perubahan<\/a><\/div>/);
    expect(full).not.toContain("map-photo-link"); // it has a photo already
    expect(full).not.toContain("add-photo");
    expect(full).not.toContain("Belum ada data");
    expect(workshopDetailPage(bare)).toContain('<progress max="6" value="0" aria-hidden="true">');
  });
  it("cannot be broken out of the JSON-LD script by contributor text", () => {
    const html = workshopDetailPage({ ...bare, name: "</script><script>alert(1)</script>" });
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("\\u003c/script>");
    expect(html).toContain(`<link rel="canonical" href="https://tambalban.dpdns.org/workshops/${bare.id}"`);
  });
});

describe("Kembali on a workshop page", () => {
  it("goes back to the list it names, and only then, without the Navigation API", () => {
    for (const fromList of [true, false]) {
      const h = clientHarness();
      let backs = 0;
      h.window.history = { back: () => { backs++; } };
      const label = h.node("label");
      const link = h.node("back"); link.querySelector = (selector: string) => selector === "span" ? label : null;
      const page = h.node("detail"); page.dataset = { lat: "-6.2452", lon: "106.7993214" };
      link.closest = (selector: string) => selector === "[data-from-list]" && page.dataset.fromList ? page : null;
      page.querySelector = (selector: string) => selector === ".page-back" ? link : selector === ".page-back span" ? label : null;
      const tapped = (match: string, element: unknown) => ({ elt: { closest: (selector: string) => selector === match ? element : null } });
      // Three rows and an ad: only the rows count.
      if (fromList) h.event("click", tapped('a[href^="/workshops/"]', { closest: () => ({ querySelectorAll: (selector: string) => selector === "li:not(.ad-slot)" ? [1, 2, 3] : [1, 2, 3, 4] }) }));
      h.forms.set(".detail-page[data-lat]", page);
      h.window.TambalBanUI.init();
      expect(label.textContent).toBe(fromList ? "Kembali ke 3 bengkel" : "");
      h.event("click", tapped('a[data-action="back"]', link), { button: 0 });
      expect(backs).toBe(fromList ? 1 : 0); // otherwise the link's own address opens
      // A workshop page reached some other way does not inherit the count.
      const other = h.node("detail-2"); other.dataset = { lat: "-6.2452", lon: "106.7993214" };
      other.querySelector = () => null;
      h.forms.set(".detail-page[data-lat]", other);
      h.window.TambalBanUI.init();
      expect(other.dataset.fromList).toBeUndefined();
    }
  });
});

describe("copying the address", () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  it.each([["Alamat disalin.", true], ["Alamat tidak bisa disalin", false]])("says %s", async (message, works) => {
    const copied: string[] = [];
    const h = clientHarness({ navigator: { clipboard: { writeText: async (text: string) => { if (!works) throw new Error("denied"); copied.push(text); } } } });
    h.nodes.set("toast", h.node("toast"));
    const button = h.node("copy"); button.hidden = true; button.dataset = { action: "copy-address", address: "Jalan Radio Dalam" };
    const page = h.node("detail"); page.dataset = { lat: "-6.2452", lon: "106.7993214" };
    page.querySelector = (selector: string) => selector === '[data-action="copy-address"]' ? button : null;
    h.forms.set(".detail-page[data-lat]", page);
    h.window.TambalBanUI.init();
    expect(button.hidden).toBe(false);
    h.event("click", { elt: { closest: (selector: string) => selector === "[data-action]" ? button : null } });
    await tick();
    expect(h.nodes.get("toast").innerHTML).toContain(message);
    expect(copied).toEqual(works ? ["Jalan Radio Dalam"] : []);
  });
});

describe("list screen script", () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const CITY = { action: "city", city: "Surabaya", lat: "-7.2575", lon: "112.7521" };
  const TWO_ROWS = [["far", "-6.2466"], ["near", "-6.2452"]];
  function listScreen(permission = "granted", restored = false, slowGps = false, places = TWO_ROWS, ad: any = null) {
    const asked: number[] = [];
    const answers: Array<() => void> = [];
    const h = clientHarness({ navigator: {
      permissions: { query: async () => ({ state: permission }) },
      geolocation: { getCurrentPosition: (ok: any) => {
        asked.push(1);
        const answer = () => ok({ coords: { latitude: -6.2443871, longitude: 106.7993214 } });
        if (slowGps) answers.push(answer); else answer();
      } },
    } });
    for (const id of ["daftar-q", "daftar-summary", "daftar-clear", "near-me", "list-retry"]) h.nodes.set(id, h.node(id));
    const root = h.node("daftar"); const results = h.node("daftar-results");
    h.nodes.set("daftar", root); h.nodes.set("daftar-results", results);
    // Two rows as the server sends them: the nearer one second.
    const dom: any[] = [];
    const list = h.node("list"); list.dataset = { near: "", summary: "2 bengkel cocok." };
    const parent = { append: (row: any) => { dom.splice(dom.indexOf(row), 1); dom.push(row); } };
    const posts: any[] = [];
    const after = (row: any, moved: any) => { dom.splice(dom.indexOf(moved), 1); dom.splice(dom.indexOf(row) + 1, 0, moved); };
    const rows = places.map(([id, lat]) => {
      const post = h.node(`patok-${id}`); post.replaceChildren = function () { this.innerHTML = ""; }; posts.push(post);
      const row: any = Object.assign(h.node(id), { dataset: { lat, lon: "106.7993214" }, querySelector: () => post, parentElement: parent });
      row.after = (moved: any) => after(row, moved);
      return row;
    });
    dom.push(...rows);
    if (ad) dom.splice(6, 0, ad);
    list.querySelectorAll = () => dom.filter(item => item !== ad);
    list.querySelector = (selector: string) => selector === ".ad-slot" ? ad : null;
    const filters = h.node("filters");
    let answered = restored;
    root.querySelector = (selector: string) => selector === ".daftar-list" && answered ? list : selector === ".daftar-filters" ? filters : null;
    const chips = ["telepon", "jam"].map(name => {
      const values: Record<string, string> = { "aria-pressed": "false" };
      return Object.assign(h.node(name), { dataset: { filter: name }, getAttribute: (key: string) => values[key], setAttribute: (key: string, value: string) => { values[key] = value; } });
    });
    h.groups.set("#daftar [data-filter]", chips); h.groups.set(".patok", posts); h.groups.set(".daftar-list", [list]);
    const answer = async () => { answered = true; h.state.requests.at(-1).resolve({ ok: true, text: async () => "<div></div>" }); await tick(); };
    const press = (index: number) => h.event("click", { elt: { closest: (selector: string) => selector === "[data-filter]" ? chips[index] : null } });
    const tap = (dataset: Record<string, string>) => h.event("click", { elt: { closest: (selector: string) => selector === "[data-action]" ? { dataset, closest: () => null } : null } });
    const type = (value: string) => { h.nodes.get("daftar-q").value = value; h.event("input", { elt: { id: "daftar-q", value } }); };
    const shown = () => dom.map(row => row.id);
    h.window.TambalBanUI.init();
    return { h, asked, answers, answer, press, tap, type, chips, shown, posts, filters, summary: () => h.nodes.get("daftar-summary").textContent as string };
  }

  it("sorts by the exact position when allowed, sending only a rounded one", async () => {
    const { h, asked, answer, shown, posts, filters, summary } = listScreen();
    await tick();
    expect(asked).toHaveLength(1);
    expect(h.state.requests.at(-1).url).toBe("/daftar/hasil?dekat=-6.244%2C106.799");
    await answer();
    expect(shown()).toEqual(["near", "far"]);
    expect(posts[1].innerHTML).toBe("<b>90</b><small>m</small>");
    expect(summary()).toBe("2 bengkel dalam 300 m, dari yang terdekat.");
    expect(filters.hidden).toBe(false);
    // HTMX snapshots the page into localStorage: nothing measured from the visitor goes with it.
    h.event("htmx:beforeHistorySave", {});
    expect(posts.map(post => post.innerHTML)).toEqual(["", ""]);
    expect(summary()).toBe("2 bengkel cocok.");
    expect(shown()).toEqual(["far", "near"]); // as the server sent them
    // No swap followed: the page on screen is whole again.
    await tick();
    expect(shown()).toEqual(["near", "far"]);
    expect(summary()).toBe("2 bengkel dalam 300 m, dari yang terdekat.");
    expect(posts[1].innerHTML).toBe("<b>90</b><small>m</small>");
  });
  it("keeps the ad after the sixth row once the list is sorted by distance, and back again", async () => {
    // Seven rows as the server sends them, farthest first.
    const places = [7, 6, 5, 4, 3, 2, 1].map(step => [`r${step}`, String(-6.2443871 - step / 1000)]);
    const { h, answer, shown } = listScreen("granted", false, false, places, { id: "ad" });
    await tick(); await answer();
    expect(shown()).toEqual(["r1", "r2", "r3", "r4", "r5", "r6", "ad", "r7"]);
    h.event("htmx:beforeHistorySave", {});
    expect(shown()).toEqual(["r7", "r6", "r5", "r4", "r3", "r2", "ad", "r1"]);
    h.window.TambalBanUI.dispose();
  });
  it("keeps + Tambah off the ad and off the list's own Tambah row", async () => {
    let report: (entries: Array<{ target: unknown; isIntersecting: boolean }>) => void = () => {};
    const h = clientHarness({ observer: class { constructor(callback: typeof report) { report = callback; } observe() {} disconnect() {} } });
    for (const id of ["daftar-q", "daftar-summary"]) h.nodes.set(id, h.node(id));
    const root = h.node("daftar"); const fab = h.node("fab"); const end = h.node("end"); const ad = h.node("ad");
    root.querySelector = (selector: string) => ({ ".fab": fab, ".daftar-end": end, ".ad-slot": ad } as Record<string, unknown>)[selector] ?? null;
    h.nodes.set("daftar", root);
    h.window.TambalBanUI.init();
    const seen = (target: unknown, isIntersecting: boolean) => { report([{ target, isIntersecting }]); return fab.hidden; };
    expect(seen(ad, true)).toBe(true);
    expect(seen(end, true)).toBe(true);
    expect(seen(ad, false)).toBe(true); // the row is still there
    expect(seen(end, false)).toBe(false);
    h.window.TambalBanUI.dispose();
  });
  it.each(["a city", "typing"])("ignores a position that arrives after %s", async (intent) => {
    const { h, answers, tap, type } = listScreen("granted", false, true);
    await tick();
    expect(answers).toHaveLength(1);
    if (intent === "a city") tap(CITY); else type("radio");
    answers[0]();
    await new Promise(resolve => setTimeout(resolve, 350)); // past the typing pause
    expect(h.state.requests.map(request => request.url).filter(url => url.includes("dekat=-6.244"))).toEqual([]);
    expect(h.state.requests).toHaveLength(1);
  });
  it.each(["typing", "a city", "a new position"])("drops an address reply that arrives after %s", async (intent) => {
    const { h, tap, type } = listScreen("prompt");
    h.nodes.get("daftar-q").value = "Dago Bandung";
    tap({ action: "search-place" });
    const geocode = h.state.requests.at(-1);
    expect(geocode.url).toBe("/api/geocode?q=Dago+Bandung");
    if (intent === "typing") type("radio"); else if (intent === "a city") tap(CITY); else tap({ action: "locate" });
    expect(geocode.opts.signal.aborted).toBe(true);
    geocode.resolve({ ok: true, status: 200, json: async () => [{ lat: -6.89, lon: 107.613 }] });
    await tick();
    expect(h.nodes.get("daftar-q").value).toBe(intent === "typing" ? "radio" : "Dago Bandung");
    expect(h.state.requests.map(request => request.url).filter(url => url.includes("dekat=-6.890"))).toEqual([]);
  });
  it("hides empty distance posts in a restored list when the position is no longer known", async () => {
    const { posts, summary } = listScreen("prompt", true);
    await tick();
    expect(posts.map(post => post.hidden)).toEqual([true, true]);
    expect(summary()).toBe("2 bengkel cocok.");
  });
  it("never asks for the position by itself, and filters what was searched", async () => {
    const { h, asked, press, chips } = listScreen("prompt");
    await tick();
    expect(asked).toHaveLength(0);
    expect(h.state.requests).toHaveLength(0);
    press(0);
    expect(chips[0].getAttribute("aria-pressed")).toBe("true");
    expect(h.state.requests.at(-1).url).toBe("/daftar/hasil?saring=telepon");
    press(0);
    expect(h.state.requests.at(-1).url).toBe("/daftar/hasil?");
  });
  it("shows the distance on a workshop's page only when reading the position is already allowed", async () => {
    for (const [permission, shown] of [["granted", true], ["prompt", false]] as const) {
      let asked = 0;
      const h = clientHarness({ navigator: {
        permissions: { query: async () => ({ state: permission }) },
        geolocation: { getCurrentPosition: (ok: any) => { asked++; ok({ coords: { latitude: -6.2443871, longitude: 106.7993214 } }); } },
      } });
      const post = h.node("post"); const straight = h.node("straight"); post.hidden = straight.hidden = true;
      const page = h.node("detail"); page.dataset = { lat: "-6.2452", lon: "106.7993214" };
      page.querySelector = (selector: string) => selector === ".detail-post" ? post : selector === ".detail-straight" ? straight : null;
      h.forms.set(".detail-page[data-lat]", page);
      h.window.TambalBanUI.init(); await tick();
      expect(asked).toBe(shown ? 1 : 0);
      expect(post.hidden).toBe(!shown);
      expect(straight.hidden).toBe(!shown);
    }
  });
});

describe("add a workshop", () => {
  const SUBMISSION = 'form[hx-post="/api/submissions"]';
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const settle = () => new Promise(resolve => setTimeout(resolve, 450)); // past the pin debounce
  const NEAR = { id: "near", name: "Ban <Dekat>", lat: -6.25622, lon: 106.7903 }; // 42 m north
  const FAR = { id: "far", name: "Ban Jauh", lat: -6.2539, lon: 106.7903 }; // 300 m

  function addScreen(h = clientHarness(), search = "") {
    h.window.location.search = search; h.window.location.pathname = "/submit";
    const field = (id: string, type = "hidden") => { const el = Object.assign(h.node(id), { name: id, type }); h.nodes.set(id, el); return el; };
    const inputs = ["lat", "lon", "city", "district", "province", "image_url"].map(id => field(id));
    const name = field("name", "text");
    const form: any = { ...h.node("form"), dataset: {}, elements: [...inputs, name], matches: (selector: string) => selector === SUBMISSION };
    name.form = form;
    for (const id of ["pin-label", "pick-note", "duplicate", "duplicate-same", "add-actions", "add-count", "add-title", "where-title", "pick", "addr", "geocode-msg"]) h.nodes.set(id, h.node(id));
    const flow = h.node("flow"); flow.dataset.step = "1";
    const next: any = Object.assign(h.node("next"), { dataset: { action: "step-next" }, disabled: false });
    h.forms.set(".add-flow", flow); h.forms.set(SUBMISSION, form); h.forms.set('[data-action="step-next"]', next);
    const container = h.nodes.get("pick"); container.dataset.map = "drop"; h.maps.splice(0, 1, container);
    h.window.TambalBanUI.init();
    const move = (zoom: number, center = [-6.2566, 106.7903]) => { h.state.zoom = zoom; h.state.center = center; h.state.move(); };
    const tap = (action: string) => h.event("click", { elt: { closest: (selector: string) => (selector === "[data-action]" ? (action === "step-next" ? next : { dataset: { action } }) : null) } });
    const answer = async (rows: unknown) => { h.state.requests.at(-1).resolve({ ok: true, json: async () => rows }); await tick(); };
    // What the browser does to the map element itself: taps, keys, wheel.
    const fire = (type: string, extra: object = {}) => { for (const cb of h.nodes.get("pick").listeners[type] || []) cb({ type, ...extra }); };
    return { h, flow, form, next, name, move, tap, fire, answer, value: (id: string) => h.nodes.get(id).value, note: (id: string) => h.nodes.get(id).textContent };
  }

  it("takes the map's centre as the pin only from street zoom", () => {
    const { move, value, note, tap, flow } = addScreen();
    move(12);
    expect(value("lat")).toBe("");
    expect(note("pick-note")).toContain("Perbesar peta");
    tap("step-next");
    expect(flow.dataset.step).toBe("1");
    move(17);
    expect([value("lat"), value("lon")]).toEqual(["-6.256600", "106.790300"]);
    expect(note("pin-label")).toBe("Pin di -6.25660, 106.79030");
    move(12);
    expect(value("lat")).toBe("");
  });

  it("warns about a published workshop within 100 m, asking with a rounded point", async () => {
    const { h, move, answer, next, flow } = addScreen();
    move(17);
    await settle();
    expect(h.state.requests.at(-1).url).toBe("/api/workshops?minLat=-6.259&maxLat=-6.255&minLng=106.788&maxLng=106.792");
    await answer([FAR, NEAR]);
    expect(h.nodes.get("duplicate").innerHTML).toContain("Ban &lt;Dekat&gt;</strong> sudah tercatat 42 m dari pin");
    expect(h.nodes.get("duplicate-same").href).toBe("/workshops/near");
    expect(h.nodes.get("duplicate-same").hidden).toBe(false);
    expect(next.textContent).toBe("Bukan, lanjut");
    expect(flow.dataset.step).toBe("1");
    // A new spot clears the warning until it is checked again.
    move(17, [-6.3, 106.8]);
    expect(h.nodes.get("duplicate").innerHTML).toBe("");
    expect(next.textContent).toBe("Lanjut");
  });

  // Around the pin at -6.2566, nearest first: 24, 42, 56 and 73 m.
  const AROUND = [
    NEAR,
    { id: "d", name: "Ban Empat", lat: -6.25594, lon: 106.7903 },
    { id: "b", name: "Ban Satu", lat: -6.25638, lon: 106.7903 },
    { id: "c", name: "Ban \"Tiga\"", lat: -6.2571, lon: 106.7903 },
    FAR,
  ];
  const listed = (html: string) => [...html.matchAll(/href="\/workshops\/([^"]+)" aria-label="Ya, sama: ([^"]+)">Ya, sama</g)].map(m => m[1]);

  it("lists up to three workshops within 100 m, nearest first, each with its own 'Ya, sama'", async () => {
    const { h, move, answer, next } = addScreen();
    move(17);
    await settle();
    await answer(AROUND);
    const html = h.nodes.get("duplicate").innerHTML;
    expect(listed(html)).toEqual(["b", "near", "c"]);
    expect(html).toContain('aria-label="Ya, sama: Ban &quot;Tiga&quot;"');
    expect(html).toContain("Ban &lt;Dekat&gt;</strong> ·&nbsp;42&nbsp;m"); // the distance does not wrap apart
    expect(h.nodes.get("duplicate-same").hidden).toBe(true); // the rows have their own
    expect(next.textContent).toBe("Bukan, lanjut");
  });

  it("takes 'Bukan, lanjut' as the answer for every listed one, and asks only about the rest", async () => {
    const { h, move, tap, answer, flow } = addScreen();
    move(17);
    tap("step-next");
    await answer(AROUND);
    expect(flow.dataset.step).toBe("1");
    tap("step-next"); // "Bukan, lanjut"
    await tick();
    expect(flow.dataset.step).toBe("2");
    move(17, [-6.25655, 106.7903]); // a slightly moved pin still has all four within 100 m
    await settle();
    await answer(AROUND);
    expect(h.nodes.get("duplicate").innerHTML).toContain("Ban Empat</strong> sudah tercatat");
    expect(h.nodes.get("duplicate-same").href).toBe("/workshops/d");
  });

  it("asks before step 2 even when Lanjut is pressed at once, then fills the area in", async () => {
    const { h, move, tap, answer, flow, next, value, note } = addScreen();
    move(17);
    tap("step-next"); // before the debounce: it checks now
    await answer([NEAR]);
    expect(flow.dataset.step).toBe("1");
    tap("step-next"); // "Bukan, lanjut"
    await tick();
    expect(flow.dataset.step).toBe("2");
    expect(h.window.history.state).toEqual({ tambahStep: 2 });
    expect(note("add-count")).toBe("2 dari 2");
    expect(h.state.requests.at(-1).url).toBe("/api/geocode/reverse?lat=-6.257&lon=106.790");
    await answer({ label: "Jalan Radio Dalam, Jakarta Selatan", city: "Jakarta Selatan", district: null, province: "DKI Jakarta" });
    expect([value("city"), value("district"), value("province")]).toEqual(["Jakarta Selatan", "", "DKI Jakarta"]);
    expect(note("pin-label")).toBe("Pin di sekitar Jalan Radio Dalam, Jakarta Selatan");
    expect(next.textContent).toBe("Lanjut");
  });

  it("goes back a step with the browser's Back, before htmx reloads the page", async () => {
    const { h, move, tap, answer, flow } = addScreen();
    move(17);
    tap("step-next");
    await answer([]);
    expect(flow.dataset.step).toBe("2");
    expect(h.popstate({ htmx: true })).toBe(true); // step 1's entry, made by htmx
    expect(flow.dataset.step).toBe("1");
    expect(h.popstate({ htmx: true })).toBe(false); // nothing of ours left: htmx takes it
    expect(h.popstate({ tambahStep: 2 })).toBe(true); // Forward
    expect(flow.dataset.step).toBe("2");
  });

  it("keeps the draft while typing, without any htmx event, and brings the pin back", async () => {
    const { h, move, name } = addScreen();
    move(17);
    name.value = "Tambal Ban Jaya";
    h.event("input", { elt: name });
    // The browser went Back and Forward: a fresh form, filled from the draft.
    h.window.TambalBanUI.dispose();
    const again = addScreen(h);
    expect([again.value("lat"), again.value("name")]).toEqual(["-6.256600", "Tambal Ban Jaya"]);
    expect(h.state.center).toEqual([-6.2566, 106.7903]);
    // "Tambah bengkel ini" from the map search starts afresh.
    h.window.TambalBanUI.dispose();
    const fresh = addScreen(h, "?name=Ban+Baru");
    expect(fresh.value("lat")).toBe("");
  });

  // A lookup that answers after the contributor moved on must not move the pin (it could put the
  // workshop where the reporter stands), nor leave "Mencari …" behind.
  const MOVED_ON: Record<string, (screen: ReturnType<typeof addScreen>) => void> = {
    "a tap on the map": ({ fire }) => { fire("pointerdown"); fire("click"); },
    "an arrow key on the map": ({ fire }) => fire("keydown", { key: "ArrowLeft" }),
    "a zoom with the wheel": ({ fire }) => fire("wheel"),
    "Lanjut": ({ tap }) => tap("step-next"),
    "Kirim": ({ h, form }) => h.event("htmx:beforeRequest", { elt: form }),
    "Forward to step 2": ({ h }) => h.popstate({ tambahStep: 2 }),
  };
  function slowGps() {
    const answers: Array<() => void> = [];
    const navigator = { geolocation: { getCurrentPosition: (ok: any) => answers.push(() => ok({ coords: { latitude: -6.2, longitude: 106.8 } })) } };
    return { answers, screen: addScreen(clientHarness({ navigator })) };
  }

  it.each(Object.keys(MOVED_ON))("ignores a position that arrives after %s", (intent) => {
    const { answers, screen } = slowGps();
    screen.move(17);
    screen.tap("locate");
    MOVED_ON[intent]!(screen);
    answers[0]!();
    expect([screen.value("lat"), screen.value("lon")]).toEqual(["-6.256600", "106.790300"]);
    expect(screen.note("geocode-msg")).not.toMatch(/^Mencari/);
  });

  it("says to wait, not to check the connection, when address lookups are refused as too many", async () => {
    const screen = addScreen();
    screen.h.nodes.get("addr").value = "Jalan Dago";
    screen.tap("geocode");
    screen.h.state.requests.at(-1).resolve({ ok: false, status: 429 });
    await tick();
    expect(screen.note("geocode-msg")).toBe("Terlalu banyak pencarian alamat. Tunggu sebentar, lalu coba lagi.");
  });

  it.each(Object.keys(MOVED_ON))("drops an address that arrives after %s", async (intent) => {
    const screen = addScreen();
    screen.move(17);
    screen.h.nodes.get("addr").value = "Jalan Dago";
    screen.tap("geocode");
    const search = screen.h.state.requests.at(-1);
    MOVED_ON[intent]!(screen);
    search.resolve({ ok: true, json: async () => [{ lat: -6.2, lon: 106.8 }] });
    await tick();
    expect([screen.value("lat"), screen.value("lon")]).toEqual(["-6.256600", "106.790300"]);
    expect(screen.note("geocode-msg")).not.toMatch(/^Mencari/);
    expect(search.opts.signal.aborted).toBe(true);
  });

  it("still takes the position after tabbing through the map", () => {
    const { answers, screen } = slowGps();
    screen.move(17);
    screen.tap("locate");
    screen.fire("keydown", { key: "Tab" });
    answers[0]!();
    expect(screen.value("lat")).toBe("-6.200000");
  });

  it.each([
    ["an error reply", (request: any) => request.resolve({ ok: false, status: 500, json: async () => ({}) })],
    ["a timeout", (request: any) => request.reject(new Error("TimeoutError"))],
  ])("checks for a duplicate again on Lanjut after %s", async (_, fail) => {
    const { h, move, tap, answer, flow, next } = addScreen();
    move(17);
    await settle();
    fail(h.state.requests.at(-1));
    await tick();
    tap("step-next");
    await answer([NEAR]);
    expect(flow.dataset.step).toBe("1");
    expect(next.textContent).toBe("Bukan, lanjut");
  });

  it("warns again on a new form, after 'Bukan, lanjut' on the last one", async () => {
    const first = addScreen();
    first.move(17);
    first.tap("step-next");
    await first.answer([NEAR]);
    first.tap("step-next"); // "Bukan, lanjut"
    await tick();
    first.h.window.TambalBanUI.dispose();
    const again = addScreen(first.h); // the draft brings the pin back
    await again.answer([NEAR]);
    expect(again.next.textContent).toBe("Bukan, lanjut");
  });

  it("fills in the area of a pin moved since, when Forward brings back step 2", async () => {
    const { h, move, tap, answer, flow, value } = addScreen();
    move(17);
    tap("step-next");
    await answer([]);
    await answer({ city: "Jakarta Selatan" });
    h.popstate({ htmx: true }); // Back
    move(17, [-6.3, 106.8]); // another spot: the city no longer holds
    h.popstate({ tambahStep: 2 }); // Forward
    expect(flow.dataset.step).toBe("2");
    await answer([]); // the duplicate check for the new spot
    expect(h.state.requests.at(-1).url).toBe("/api/geocode/reverse?lat=-6.300&lon=106.800");
    await answer({ city: "Depok" });
    expect(value("city")).toBe("Depok");
  });

  it("does not let Forward skip the duplicate warning", async () => {
    const { h, move, tap, answer, flow, next } = addScreen();
    move(17);
    tap("step-next");
    await answer([]);
    h.popstate({ htmx: true }); // Back
    move(17, [-6.2563, 106.7903]);
    h.popstate({ tambahStep: 2 }); // Forward
    await answer([NEAR]);
    expect(h.window.history.backs).toBe(1);
    h.popstate({ htmx: true }); // the browser does go back
    expect(flow.dataset.step).toBe("1");
    expect(next.textContent).toBe("Bukan, lanjut");
  });

  it("does not send while the photo is still uploading", async () => {
    const { h, move, form } = addScreen();
    move(17);
    for (const id of ["toast", "photo-status"]) h.nodes.set(id, h.node(id));
    h.event("change", { elt: { id: "photo", files: [{ name: "a.jpg" }], isConnected: true, value: "", closest: () => form, matches: () => false } });
    const held = () => { let prevented = false; h.event("htmx:beforeRequest", { elt: form }, { preventDefault() { prevented = true; } }); return prevented; };
    expect(held()).toBe(true);
    expect(h.nodes.get("toast").innerHTML).toContain("Foto masih diunggah");
    h.state.requests.at(-1).resolve({ ok: true, json: async () => ({ url: "/images/workshops/a.webp" }) });
    await tick();
    expect(held()).toBe(false);
  });

  it("forgets the step 2 a reload leaves in history, so that Back and Ubah still work", () => {
    const h = clientHarness();
    h.window.history.state = { tambahStep: 2 }; // the browser keeps it, but the page starts at step 1
    addScreen(h);
    expect(h.window.history.state).toBeNull();
  });

  it("does not send a form without a pin", () => {
    const { h, form, flow } = addScreen();
    let prevented = false;
    h.event("htmx:beforeRequest", { elt: form }, { preventDefault() { prevented = true; } });
    expect(prevented).toBe(true);
    expect(flow.dataset.step).toBe("1");
  });
});

describe("app invitation", () => {
  const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const DAY = 864e5;
  const stored = (value?: number) => {
    const items = new Map<string, string>(value === undefined ? [] : [["tambalban-app-closed", String(value)]]);
    return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, v: string) => { items.set(key, v); } };
  };
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  function start(opts: Parameters<typeof clientHarness>[0] = {}) {
    const h = clientHarness(opts);
    h.window.TambalBanUI.init();
    const flags = () => ({ ...(h.window.document.documentElement.dataset as Record<string, string>) });
    const close = () => h.event("click", { elt: { closest: (selector: string) => selector === "[data-action]" ? { dataset: { action: "app-close" }, closest: () => null } : null } });
    return { h, flags, close };
  }

  it.each([
    ["an Android phone", ANDROID, false, "yes"],
    ["an iPhone", IPHONE, false, "no"],
    ["the installed web app", ANDROID, true, "no"],
  ])("invites %s: %s", (_name, userAgent, installed, expected) => {
    expect(start({ navigator: { userAgent }, installed }).flags().phoneApp).toBe(expected);
  });
  it.each([
    ["never closed", stored(), "open"],
    ["closed 29 days ago", stored(Date.now() - 29 * DAY), "closed"],
    ["closed 31 days ago", stored(Date.now() - 31 * DAY), "open"],
    ["storage blocked", blocked, "open"],
  ])("shows the banners when %s", (_name, storage, expected) => {
    expect(start({ storage }).flags().appBanner).toBe(expected);
  });
  it("remembers a closed banner, and still closes when storage is blocked", () => {
    const storage = stored();
    const open = start({ storage });
    open.close();
    expect(open.flags().appBanner).toBe("closed");
    expect(Date.now() - Number(storage.items.get("tambalban-app-closed"))).toBeLessThan(5000);
    const private_ = start({ storage: blocked });
    private_.close();
    expect(private_.flags().appBanner).toBe("closed");
  });

  it("offers the app on the map screen with two phone banners and a desktop card, and by QR in the footer", () => {
    const html = homePage();
    for (const kind of ["app-float", "app-thin", "app-card"]) {
      // A named section: an <aside> here would be a complementary landmark inside the map's own (axe).
      const banner = new RegExp(`<section class="app-banner ${kind}" aria-label="Aplikasi Android"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
      expect(banner, kind).toContain(`href="${PLAY_URL}"`);
      expect(banner, kind).toContain('data-action="app-close"');
    }
    expect(html).toContain('class="footer-app"');
    // Banners belong to the map screen; other public pages only have the footer code, admin screens neither.
    expect(loginPage()).not.toContain("app-banner");
    expect(loginPage()).toContain('src="/play-qr.svg"');
    expect(adminQueuePage([submission], {}, NOW)).not.toContain("/play-qr.svg");
  });
  it("labels the QR file with the listing the badge opens, so a new address means a new code", () => {
    // What the code itself holds was checked once with a barcode reader.
    // @ts-expect-error import.meta.url exists in Vitest's Node ESM runtime, not the Worker type library.
    expect(readFileSync(new URL("../../public/play-qr.svg", import.meta.url), "utf8")).toContain(`<title>${PLAY_URL}</title>`);
  });
});

describe("ad slots", () => {
  const session = { email: null, admin: false };
  const base = { ...submission, verified: true, image_url: null };
  const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ ...base, name: `Bengkel ${i + 1}` }));

  it("are nowhere while the setting is off", () => {
    for (const html of [homePage(), daftarPage({}, { rows: rows(8), more: false }, session), workshopDetailPage(base)]) {
      expect(html).not.toContain("ad-slot");
      expect(html).not.toContain("Iklan");
    }
  });
  it("sits after the sixth row of the list, and not in a shorter one", () => {
    const items = daftarResults({}, { rows: rows(8), more: false }, true).match(/<li[^>]*>/g)!;
    expect(items.map((item) => item.includes("ad-slot"))).toEqual([false, false, false, false, false, false, true, false, false]);
    expect(daftarResults({}, { rows: rows(5), more: false }, true)).not.toContain("ad-slot");
  });
  it("sits under a workshop's details, and waits on the map screen for the results", () => {
    const detail = workshopDetailPage(base, session, true);
    expect(detail.indexOf("ad-slot")).toBeGreaterThan(detail.indexOf("detail-missing"));
    expect(detail).toContain('<span class="ad-label">Iklan</span>');
    expect(homePage(session, true)).toContain('<template id="ad-row"><li class="ad-slot"');
  });
});

describe("password fields", () => {
  it("each have an eye button with a spoken name and no text", () => {
    const session = { email: null, admin: false };
    for (const html of [loginPage(), registerPage(), resetPasswordPage("token", session), adminLoginPage()]) {
      const eyes = [...html.matchAll(/<button type="button" class="reveal" data-action="toggle-password" aria-controls="password" aria-pressed="false" aria-label="Tampilkan password">(.*?)<\/button>/gs)];
      expect(eyes).toHaveLength(html.match(/type="password"/g)!.length);
      expect(eyes[0]![1]!.match(/<svg /g)).toHaveLength(2); // eye and crossed eye
      expect(eyes[0]![1]!.replace(/<[^>]+>/g, "").trim()).toBe("");
    }
  });

  it("are shown and hidden by the eye, which keeps its icons", () => {
    const h = clientHarness();
    h.window.TambalBanUI.init();
    const input = h.node("password");
    input.type = "password";
    h.nodes.set("password", input);
    const attrs: Record<string, string> = { "aria-controls": "password" };
    const button = { dataset: { action: "toggle-password" }, textContent: "icons", getAttribute: (name: string) => attrs[name], setAttribute: (name: string, value: string) => { attrs[name] = value; } };
    const press = () => h.event("click", { elt: { closest: (selector: string) => (selector === "[data-action]" ? button : null) } });
    press();
    expect([input.type, attrs["aria-pressed"], button.textContent]).toEqual(["text", "true", "icons"]);
    press();
    expect([input.type, attrs["aria-pressed"], button.textContent]).toEqual(["password", "false", "icons"]);
  });
});

describe("suggested changes in the views (F5)", () => {
  const change = {
    id: "77777777-7777-4777-8777-000000000001", kind: "update" as const, sender_email: "a@x.test", note: "<b>buka</b>", created_at: "2025-01-01T00:00:00.000Z",
    changes: { phone: "0899", opening_hours: null, services: ["car_tyres" as const] },
    workshop: { ...submission, verified: true, phone: "0811", opening_hours: "24 jam" },
  };

  it("queues a change with the new submissions, oldest first, beside what is published", () => {
    const html = adminQueuePage([submission], { suggestions: [change] }, NOW);
    expect(html).toContain("2 menunggu, terlama dulu");
    expect(html.indexOf(`data-id="${change.id}"`)).toBeLessThan(html.indexOf(`data-id="${submission.id}"`));
    expect(html).toContain(`hx-post="/api/admin/changes/${change.id}/apply?next=${submission.id}"`);
    expect(html).toContain(`hx-post="/api/admin/changes/${change.id}/reject?next=${submission.id}"`);
    for (const field of ["phone", "opening_hours", "services"]) expect(html).toContain(`name="apply_${field}" value="true" checked`);
    expect(html).not.toContain('name="apply_name"'); // only what was proposed
    expect(html).toMatch(/Sekarang<\/dt><dd>0811<\/dd>[\s\S]*Usulan<\/dt><dd>0899<\/dd>/);
    expect(html).toMatch(/Sekarang<\/dt><dd>24 jam<\/dd>[\s\S]*Usulan<\/dt><dd><span class="no-data">Kosong<\/span>/);
    expect(html).toContain("&lt;b&gt;buka&lt;/b&gt;");
    expect(html.match(/data-variant="primary"/g)).toHaveLength(1); // one yellow action
  });

  it("leaves changes out of selecting several, and says so when they could not be loaded", () => {
    const selecting = adminQueuePage([submission], { selecting: true, suggestions: [change] }, NOW);
    expect(selecting).toContain("1 menunggu");
    expect(selecting).not.toContain(change.id);
    const failed = adminQueuePage([submission], { suggestions: null }, NOW);
    expect(failed).toContain("Usulan perubahan belum bisa dimuat");
    expect(failed).toContain(`data-id="${submission.id}"`);
  });

  it("shows a pin request on a map, old and new, and warns about a large move", () => {
    const at = (lat: number) => adminQueuePage([], { suggestions: [{ ...change, kind: "location" as const, changes: {}, to: { lat, lon: change.workshop.lon } }] }, NOW);
    const near = at(change.workshop.lat + 0.0005);
    expect(near).toContain("<span>Lokasi pin</span>");
    expect(near).toContain(`data-map="compare" data-lat="${change.workshop.lat + 0.0005}"`);
    expect(near).toContain(`data-old-lat="${change.workshop.lat}"`);
    expect(near).toContain("Dipindah <strong>56 m</strong>");
    expect(near).toContain("Terapkan lokasi baru");
    expect(near).not.toContain("apply_");
    expect(near).not.toContain("Geseran besar");
    expect(at(change.workshop.lat + 0.01)).toContain("Geseran besar");
    expect(profilPage({ email: "a@x.test", full_name: null, username: null }, false, [], false, [{ id: "1", kind: "location", note: null, payload: "{}", workshop_id: "w-1", name: "Ban Ana", verified: 1, status: "pending", decision_note: null, created_at: "2026-01-01" }])).toContain("Usulan lokasi pin");
  });

  it("shows a closure report and a duplicate report, each with its own two answers", () => {
    const report = (over: object) => ({ ...change, changes: {}, ...over });
    const closed = adminQueuePage([], { suggestions: [report({ kind: "closed", state: "moved" }), report({ id: "2", kind: "closed", state: "closed" })] }, NOW);
    expect(closed).toContain("<span>Dilaporkan tutup</span>");
    expect(closed).toContain("Sudah pindah");
    expect(closed).toContain("2 laporan tutup");
    expect(closed).toMatch(/type="submit"[^>]*>Tandai tutup<\/button>/);
    expect(closed).toContain(">Tetap tayang</button>");
    const other = { id: "w-2", name: "Ban <Dua>", address: "Jalan Dua", lat: change.workshop.lat + 0.0005, lon: change.workshop.lon, verified: true };
    const twin = adminQueuePage([], { suggestions: [report({ kind: "duplicate", other })] }, NOW);
    expect(twin).toContain(`name="target" value="${change.workshop.id}" checked`);
    expect(twin).toContain('name="target" value="w-2"');
    expect(twin).toContain("Ban &lt;Dua&gt;");
    expect(twin).toContain("56 m");
    expect(twin).toContain(">Bukan ganda</button>");
    expect(twin.match(/data-variant="primary"/g)).toHaveLength(1);
    expect(adminQueuePage([], { suggestions: [report({ kind: "duplicate" })] }, NOW)).toContain("sudah dihapus");
  });

  it("lists a contributor's requests with the decision, newest first among their submissions", () => {
    const user = { email: "a@x.test", full_name: null, username: null };
    const own = (over: object) => ({ id: "1", kind: "update", note: null, payload: "{}", workshop_id: "w-1", name: "Ban Ana", verified: 1, status: "pending", decision_note: null, created_at: "2026-03-01T00:00:00.000Z", ...over });
    const html = profilPage(user, false, [{ id: "s-1", name: "Kiriman lama", verified: 0, verified_at: null, created_at: "2026-01-01T00:00:00.000Z" }], false, [
      own({ status: "rejected", decision_note: "Nomor <salah>", created_at: "2025-12-01T00:00:00.000Z" }),
      own({ status: "partially_applied" }),
    ], true);
    expect(html).toMatch(/Diterapkan sebagian[\s\S]*Kiriman lama[\s\S]*Ditolak[\s\S]*Alasan: Nomor &lt;salah&gt;/);
    expect(html).toContain('href="/workshops/w-1"');
    expect(html).toContain("Usulanmu akan diperiksa admin");
  });
});

