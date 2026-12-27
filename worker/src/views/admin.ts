// Admin screens for workshops: the review queue, the edit form and the data table.
import { esc, layout, errorToast, successToast, checkbox, field } from "./layout";
import { BOOST, button, storedPhoto } from "./components";
export { storedPhoto };
import { SERVICE_LABELS } from "./pages";
import { DUPLICATE_METERS, type ReviewItem } from "../lib/moderation";
import { metersBetween } from "../lib/moderation";
import { CHANGE_FIELDS, CHANGE_LABELS, CLOSED_STATES, LARGE_MOVE_M, REQUEST_TITLES, type ChangeField, type PendingChange } from "../lib/changes";
import type { Workshop } from "../lib/supabase";
import type { LogEntry } from "../lib/audit";
import type { Entry as PairEntry, Pair, Quality, TrackRecord } from "../lib/quality";

const DELETE_TEXT = "Kiriman dan datanya hilang permanen, dan tidak bisa dikembalikan. Pengirim tidak mendapat penjelasan.";
const REJECT_TEXT = "Kiriman tidak tayang dan keluar dari antrian. Datanya tetap tersimpan dan bisa ditayangkan lagi dari Data.";
const CLOSE_TEXT = "Bengkel ini hilang dari peta, dan halamannya mengatakan sudah tutup. Datanya tetap tersimpan.";
const UNPUBLISH_TEXT = "Bengkel ini hilang dari peta web dan aplikasi Android. Datanya tetap tersimpan dan bisa ditayangkan lagi.";
/** Messages shown after a redirect, keyed by the `done` query value. */
const DONE = new Map([["applied", "Usulan diterapkan."], ["rejected", "Usulan ditolak."], ["published", "Diterbitkan."], ["deleted", "Kiriman dihapus."], ["saved", "Perubahan disimpan."], ["closed", "Ditandai tutup."], ["reverted", "Nilai lama dikembalikan."], ["merged", "Digabungkan."], ["unpublished", "Terbit dibatalkan."]]);
/** ui.js lifts this into the toast; without scripts it reads where it stands. */
const flash = (done?: string) => (DONE.has(done ?? "") ? `<div data-flash>${successToast(DONE.get(done!)!)}</div>` : "");

const blank = (value: string | null | undefined) => !value?.trim();
const shortAddress = (w: Workshop) => [w.address, w.city].filter((v) => !blank(v)).join(", ");
const noData = (text = "Belum ada data") => `<span class="no-data">${text}</span>`;

export function relativeTime(iso: string, now: Date): string {
  const seconds = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (Number.isNaN(seconds)) return "pada waktu yang tidak tercatat";
  if (seconds < 60) return "baru saja";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} menit lalu`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} jam lalu`;
  if (seconds < 30 * 86_400) return `${Math.floor(seconds / 86_400)} hari lalu`;
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(iso));
}

export function missingFields(w: Workshop): string[] {
  return [
    blank(w.address) && "alamat",
    blank(w.phone) && blank(w.whatsapp) && "nomor",
    blank(w.opening_hours) && "jam",
    !SERVICE_LABELS.some(([key]) => w[key]) && "layanan",
    blank(w.image_url) && "foto",
  ].filter((v): v is string => !!v);
}

function flags(item: ReviewItem): string[] {
  const close = item.near.filter((n) => n.meters <= DUPLICATE_METERS).length;
  return [
    close > 0 && `${close} bengkel dalam ${DUPLICATE_METERS} m`,
    blank(item.image_url) && "Tanpa foto",
    blank(item.phone) && blank(item.whatsapp) && "Tanpa nomor",
    blank(item.address) && "Alamat kosong",
  ].filter((v): v is string => !!v);
}

function confirmSheet(id: string, title: string, text: string, confirm: string, cancel: string): string {
  return `<dialog id="${esc(id)}" class="sheet" aria-labelledby="${esc(id)}-title" aria-describedby="${esc(id)}-text">
    <h2 id="${esc(id)}-title">${esc(title)}</h2><p id="${esc(id)}-text">${esc(text)}</p>
    ${confirm}<button type="button" class="btn" data-variant="outline" data-dialog-close autofocus>${esc(cancel)}</button>
  </dialog>`;
}

const sentLine = (item: Pick<ReviewItem, "created_at" | "sender_email">, now: Date, records?: Map<string, TrackRecord>) => {
  const record = item.sender_email ? records?.get(item.sender_email) : undefined;
  return `Dikirim ${esc(relativeTime(item.created_at, now))}${item.sender_email ? ` oleh ${esc(item.sender_email)}` : ""}${record ? ` · ${record.sent} kiriman, ${record.accepted} diterima` : ""}`;
};

function photoBlock(item: ReviewItem): string {
  const photo = storedPhoto(item.image_url);
  if (!photo) return `<p class="review-photo is-empty">${blank(item.image_url) ? "Tanpa foto" : "Foto dari alamat luar, tidak ditampilkan"}</p>`;
  return `<a class="review-photo" href="${esc(photo)}" target="_blank" rel="noopener noreferrer"><img src="${esc(photo)}" alt="Foto ${esc(item.name)}" /><span>Buka ukuran penuh</span></a>`;
}

/** data-near-* puts the closest published workshop on the map next to this one. */
function nearData(item: ReviewItem): string {
  const near = item.near[0];
  return near ? ` data-near-name="${esc(near.name)}" data-near-lat="${near.lat}" data-near-lon="${near.lon}"` : "";
}

// ---------- queue ----------

/** What waits for a decision: a new workshop, or a change to one on the map. */
type Entry = { id: string; created_at: string; item: ReviewItem; change?: undefined } | { id: string; created_at: string; change: PendingChange; item?: undefined };

function changeRow({ id, change }: { id: string; change: PendingChange }, now: Date, currentId?: string, keep = ""): string {
  const fields = CHANGE_FIELDS.filter((field) => field in change.changes).map((field) => CHANGE_LABELS[field]).join(", ");
  return `<li data-id="${esc(id)}"><a class="queue-item" href="/admin?id=${esc(id)}${keep}"${id === currentId ? ' aria-current="true"' : ""} ${BOOST}><span class="queue-text">
      <span class="queue-name">${esc(change.workshop.name)}</span>
      <span>${change.to ? "Lokasi pin" : change.kind === "closed" ? "Dilaporkan tutup" : change.kind === "duplicate" ? "Dilaporkan ganda" : `Ubah: ${esc(fields)}`}</span>
      <span class="queue-time">Dikirim ${esc(relativeTime(change.created_at, now))}</span>
      <span class="flags"><span class="flag">${change.kind === "closed" || change.kind === "duplicate" ? "Laporan" : "Usulan perubahan"}</span></span>
    </span></a></li>`;
}

/** [query value, entry kind, label] */
const KINDS = [["baru", "new", "Bengkel baru"], ["data", "update", "Usulan data"], ["pin", "location", "Pin"], ["tutup", "closed", "Tutup"], ["ganda", "duplicate", "Ganda"]] as const;

function queueList(entries: Entry[], now: Date, opts: { currentId?: string; selecting?: boolean; failed?: boolean; chips?: string; kind?: string } = {}): string {
  // shortcut: the filter holds while browsing; a decision returns to the whole queue.
  const keep = opts.kind ? `&jenis=${opts.kind}` : "";
  const rows = entries
    .map((entry) => {
      if (entry.change) return changeRow(entry, now, opts.currentId, keep);
      const item = entry.item;
      const photo = storedPhoto(item.image_url);
      const summary = `<span class="queue-text">
          <span class="queue-name">${esc(item.name)}</span>
          <span>${esc(shortAddress(item) || "Alamat kosong")}</span>
          <span class="queue-time">Dikirim ${esc(relativeTime(item.created_at, now))}</span>
          <span class="flags">${flags(item).map((f) => `<span class="flag">${esc(f)}</span>`).join(" ")}</span>
        </span>${photo ? `<img src="${esc(photo)}" alt="" width="72" height="72" loading="lazy" />` : ""}`;
      return opts.selecting
        ? `<li data-id="${esc(item.id)}"><label class="queue-item"><input type="checkbox" class="q-cb checkbox" data-id="${esc(item.id)}" aria-label="Pilih ${esc(item.name)}" />${summary}</label></li>`
        : `<li data-id="${esc(item.id)}"><a class="queue-item" href="/admin?id=${esc(item.id)}${keep}"${item.id === opts.currentId ? ' aria-current="true"' : ""} ${BOOST}>${summary}</a></li>`;
    })
    .join("");
  const bulk = `<div id="bulk-bar" class="bulk-bar hidden">
      <span id="bulk-count"></span>
      ${button("Terbitkan terpilih", { action: "bulk-publish" })}
      ${button("Hapus terpilih", { variant: "destructive", action: "bulk-remove" })}
      ${button("Batal", { variant: "ghost", action: "bulk-clear" })}
    </div>
    <label class="select-all"><input type="checkbox" data-select-all class="checkbox" />Pilih semua</label>`;
  return `<section class="queue-list" aria-label="Daftar antrian">
    <header class="queue-head">
      <div><h1>Antrian</h1><p id="queue-count">${entries.length} menunggu, terlama dulu</p></div>
      <a class="back-link" href="${opts.selecting ? "/admin" : "/admin?pilih=1"}" ${BOOST}>${opts.selecting ? "Selesai" : "Pilih beberapa"}</a>
    </header>
    ${opts.chips ?? ""}
    ${opts.selecting ? bulk : ""}
    ${opts.failed ? FAILED : ""}
    <ul id="queue">${rows}</ul>
  </section>`;
}

/** Every field, filled or not, so a gap is visible before publishing. */
function reviewData(item: Workshop): string {
  const services = SERVICE_LABELS.filter(([key]) => item[key]).map(([, label]) => label).join(", ");
  const fields: Array<[string, string | null]> = [
    ["Alamat", item.address], ["Kota", item.city],
    ["Telepon", item.phone], ["WhatsApp", item.whatsapp],
    ["Jam buka", item.opening_hours], ["Layanan", services],
    ["Kecamatan", item.district], ["Provinsi", item.province],
    ["Website", item.website], ["Instagram", item.instagram],
  ];
  return `<dl class="review-data">${fields
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${blank(value) ? noData() : esc(value!)}</dd></div>`)
    .join("")}</dl>`;
}

const mapsLink = (at: { lat: number; lon: number }, label: string) =>
  `<a class="back-link" href="https://www.google.com/maps/search/?api=1&query=${at.lat},${at.lon}" target="_blank" rel="noopener">${label} ↗</a>`;

function reviewPanel(item: ReviewItem, nextId: string, now: Date, canReject = false, records?: Map<string, TrackRecord>): string {
  const close = item.near.filter((n) => n.meters <= DUPLICATE_METERS);
  const duplicate = close[0];
  const id = esc(item.id);
  return `<section class="review" aria-labelledby="review-title">
    <header><h2 id="review-title">${esc(item.name)}</h2><p>${sentLine(item, now, records)}</p></header>
    ${duplicate ? `<div class="duplicate">
      <p><strong>Mungkin ganda.</strong> ${esc(duplicate.name)} sudah tayang ${Math.round(duplicate.meters)} m dari sini.${close.length > 1 ? ` Ada ${close.length - 1} lagi dalam ${DUPLICATE_METERS} m.` : ""}</p>
      <a href="/workshops/${esc(duplicate.id)}" target="_blank" rel="noopener">Lihat ${esc(duplicate.name)} ↗</a>
    </div>` : ""}
    <div class="review-media">
      ${photoBlock(item)}
      <div class="review-map" data-map="review" data-lat="${item.lat}" data-lon="${item.lon}"${nearData(item)} role="region" aria-label="Peta posisi kiriman"></div>
    </div>
    <p>${mapsLink(item, "Buka di Google Maps")}</p>
    ${reviewData(item)}
    <div class="review-foot">
      <div class="review-actions">
        <button type="button" class="btn" data-variant="primary" hx-post="/api/admin/submissions/${id}/publish?next=${esc(nextId)}" hx-target="#toast" hx-disabled-elt="this">Setujui &amp; tayangkan</button>
        <a class="btn" data-variant="outline" href="/admin/workshops/${id}/edit" ${BOOST}>Edit dulu</a>
      </div>
      ${canReject
        ? `<button type="button" class="danger-link" data-dialog-open="reject-dialog" aria-haspopup="dialog">Tolak</button>`
        : `<button type="button" class="danger-link" data-dialog-open="delete-dialog" aria-haspopup="dialog">Hapus permanen</button>`}
    </div>
    ${canReject
      ? confirmSheet("reject-dialog", `Tolak ${item.name}?`, REJECT_TEXT,
        `<button type="button" class="btn" data-variant="destructive" data-dialog-close hx-post="/api/admin/submissions/${id}/reject?next=${esc(nextId)}" hx-target="#toast">Tolak kiriman</button>`,
        "Jangan tolak")
      : confirmSheet("delete-dialog", `Hapus ${item.name}?`, DELETE_TEXT,
        `<button type="button" class="btn" data-variant="destructive" data-dialog-close hx-post="/api/admin/submissions/${id}/remove?next=${esc(nextId)}" hx-target="#toast">Hapus permanen</button>`,
        "Jangan hapus")}
  </section>`;
}

const FAILED = `<div class="alert notice-error" role="alert"><p>Usulan perubahan belum bisa dimuat. Coba muat ulang halaman.</p></div>`;

function changeValue(field: ChangeField, value: unknown, name: string): string {
  if (field === "services") {
    const labels = SERVICE_LABELS.filter(([key]) => (value as string[]).includes(key)).map(([, label]) => label);
    return labels.length ? esc(labels.join(", ")) : noData("Tidak ada");
  }
  if (field === "image_url") {
    const photo = storedPhoto(value as string | null);
    return photo ? `<a href="${esc(photo)}" target="_blank" rel="noopener noreferrer"><img src="${esc(photo)}" alt="Foto ${esc(name)}" /></a>` : noData("Tanpa foto");
  }
  return blank(value as string | null) ? noData("Kosong") : esc(value as string);
}

/** A suggested change beside what is published: only the ticked fields are written (F7). */
/** What a closure or duplicate report asks the admin to look at. */
function reportBody(change: PendingChange, closures: number): string {
  const w = change.workshop;
  if (change.kind === "closed") {
    return `${closures > 1 ? `<div class="duplicate"><p><strong>${closures} laporan tutup</strong> untuk bengkel ini.</p></div>` : ""}
    <p>Kata pengirim: <strong>${CLOSED_STATES[change.state ?? "unsure"]}</strong></p>`;
  }
  const other = change.other;
  if (!other) return `<p>Entri yang disebut sama sudah dihapus. Tidak ada yang perlu digabung.</p>`;
  const entry = (one: { id: string; name: string; address?: string | null; verified?: boolean }, checked: boolean) =>
    `<li><label class="service-option"><input type="radio" class="radio" name="target" value="${esc(one.id)}"${checked ? " checked" : ""} /><span>${esc(one.name)}</span></label>
      <p>${esc(one.address || "Alamat kosong")}${one.verified ? "" : " · tidak tayang"} · <a class="back-link" href="/admin/workshops/${esc(one.id)}/edit" target="_blank" rel="noopener">Buka ${esc(one.name)} ↗</a></p></li>`;
  return `<div class="review-map" data-map="review" data-lat="${w.lat}" data-lon="${w.lon}" data-near-name="${esc(other.name)}" data-near-lat="${other.lat}" data-near-lon="${other.lon}" role="region" aria-label="Peta kedua entri"></div>
    <p>Jarak kedua pin <strong>${Math.round(metersBetween(w.lat, w.lon, other.lat, other.lon))} m</strong>.</p>
    <fieldset class="change-list"><legend>Yang dibatalkan terbit</legend><ul>${entry(w, true)}${entry(other, false)}</ul></fieldset>`;
}

function changePanel(change: PendingChange, nextId: string, now: Date, closures = 1, records?: Map<string, TrackRecord>): string {
  const w = change.workshop;
  const id = esc(change.id);
  const current = (field: ChangeField) => field === "services" ? SERVICE_LABELS.filter(([key]) => w[key]).map(([key]) => key) : w[field];
  const fields = CHANGE_FIELDS.filter((field) => field in change.changes).map((field) => `<li>
      <label class="service-option"><input type="checkbox" class="checkbox" name="apply_${field}" value="true" checked aria-describedby="diff-${field}" />${CHANGE_LABELS[field]}</label>
      <dl id="diff-${field}"><div><dt>Sekarang</dt><dd>${changeValue(field, current(field), w.name)}</dd></div><div><dt>Usulan</dt><dd>${changeValue(field, change.changes[field], w.name)}</dd></div></dl>
    </li>`).join("");
  const report = change.kind === "closed" || change.kind === "duplicate";
  const act = change.kind === "duplicate" && !change.other ? "" : change.kind === "closed" ? "Tandai tutup" : report ? "Batalkan terbit" : change.to ? "Terapkan lokasi baru" : "Terapkan yang dicentang";
  const moved = change.to ? Math.round(metersBetween(w.lat, w.lon, change.to.lat, change.to.lon)) : 0;
  const what = change.to ? `${moved > LARGE_MOVE_M ? `<div class="duplicate"><p><strong>Geseran besar.</strong> Periksa apakah masih bengkel yang sama.</p></div>` : ""}
    <div class="review-map" data-map="compare" data-lat="${change.to.lat}" data-lon="${change.to.lon}" data-old-lat="${w.lat}" data-old-lon="${w.lon}" role="region" aria-label="Peta posisi lama dan usulan"></div>
    <p>Dipindah <strong>${moved} m</strong>. ${mapsLink(change.to, "Buka titik usulan di Google Maps")}</p>`
    : report ? reportBody(change, closures) : "";
  return `<form class="review" aria-labelledby="review-title" hx-post="/api/admin/changes/${id}/apply?next=${esc(nextId)}" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-disabled-elt="find button[type=submit]">
    <header><h2 id="review-title">${esc(w.name)}</h2><p>${REQUEST_TITLES[change.kind]}. ${sentLine(change, now, records)}</p></header>
    ${w.verified ? "" : `<div class="duplicate"><p><strong>Bengkel ini tidak tayang.</strong> Keputusan di sini tidak menayangkannya.</p></div>`}
    <p><a class="back-link" href="/workshops/${esc(w.id)}" target="_blank" rel="noopener">Lihat halaman bengkel ↗</a></p>
    ${change.note ? `<p class="change-note"><strong>Catatan pengirim:</strong> ${esc(change.note)}</p>` : ""}
    ${what || `<fieldset class="change-list"><legend>Centang yang mau diterapkan</legend><ul>${fields}</ul></fieldset>`}
    <div class="field"><label class="label" for="reason">Alasan kalau ditolak <span class="optional">(opsional, dibaca pengirim)</span></label>
      <textarea id="reason" name="reason" class="textarea" rows="2" maxlength="500"></textarea></div>
    <div class="review-foot"><div class="review-actions">
      ${act ? `<button type="submit" class="btn" data-variant="primary">${act}</button>` : ""}
      <button type="button" class="btn" data-variant="outline" hx-post="/api/admin/changes/${id}/reject?next=${esc(nextId)}" hx-target="#toast" hx-disabled-elt="this">${change.kind === "closed" ? "Tetap tayang" : change.kind === "duplicate" ? "Bukan ganda" : "Tolak"}</button>
    </div></div>
  </form>`;
}

/** The id to open after deciding on entries[index]: the following one, wrapping round; "" when it was the last. */
function nextAfter(items: Array<{ id: string }>, index: number): string {
  return items.length > 1 ? items[(index + 1) % items.length].id : "";
}

export function adminQueuePage(
  items: ReviewItem[],
  view: { id?: string; selecting?: boolean; done?: string; suggestions?: PendingChange[] | null; canReject?: boolean; records?: Map<string, TrackRecord>; kind?: string } = {},
  now = new Date(),
): string {
  let body: string;
  let back: { href: string; title: string; aside: string } | undefined;
  const failed = view.suggestions === null;
  // Selecting several is for new submissions only: a suggested change is read field by field.
  const entries: Entry[] = [
    ...items.map((item) => ({ id: item.id, created_at: item.created_at, item })),
    ...(view.selecting ? [] : view.suggestions ?? []).map((change) => ({ id: change.id, created_at: change.created_at, change })),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const kindOf = (entry: Entry) => (entry.change ? entry.change.kind : "new");
  const kind = view.selecting ? undefined : KINDS.find(([slug]) => slug === view.kind);
  const chips = view.selecting || !entries.length ? "" : `<nav class="queue-kinds" aria-label="Saring antrian">${[["", "", "Semua"] as const, ...KINDS].map(([slug, key, label]) => {
    const count = key ? entries.filter((entry) => kindOf(entry) === key).length : entries.length;
    return count ? `<a href="/admin${slug ? `?jenis=${slug}` : ""}"${(kind?.[0] ?? "") === slug ? ' aria-current="true"' : ""} ${BOOST}>${label} (${count})</a>` : "";
  }).join("")}</nav>`;
  if (kind) entries.splice(0, entries.length, ...entries.filter((entry) => kindOf(entry) === kind[1]));
  if (!entries.length && kind) {
    body = `${flash(view.done)}<div class="queue-done"><h1>Tidak ada lagi</h1><p>Tidak ada yang menunggu di jenis ini.</p>
      <a class="btn" data-variant="primary" href="/admin" ${BOOST}>Lihat semua antrian</a></div>`;
  } else if (!entries.length) {
    body = `${flash(view.done)}${failed ? FAILED : ""}<div class="queue-done"><h1>Antrian kosong</h1>
      <p>Semua kiriman sudah ditinjau. Sambil menunggu, rapikan data yang masih bolong.</p>
      <a class="btn" data-variant="primary" href="/admin/data?filter=tanpa-nomor" ${BOOST}>Lihat data tanpa nomor</a></div>`;
  } else if (view.selecting) {
    body = queueList(entries, now, { selecting: true });
  } else {
    // Without an id, wide screens preview the oldest and narrow screens show the list alone.
    const found = entries.findIndex((entry) => entry.id === view.id);
    const index = Math.max(found, 0);
    const gone = view.id && found < 0 ? errorToast("Kiriman itu sudah tidak ada di antrian.") : "";
    const entry = entries[index]!;
    body = `${flash(view.done)}${gone}<div class="queue-layout" data-view="${found >= 0 ? "review" : "list"}">
      ${queueList(entries, now, { currentId: entry.id, failed, chips, kind: kind?.[0] })}
      ${entry.change ? changePanel(entry.change, nextAfter(entries, index), now, entries.filter((one) => one.change?.kind === "closed" && one.change.workshop.id === entry.change.workshop.id).length, view.records) : reviewPanel(entry.item, nextAfter(entries, index), now, view.canReject, view.records)}
    </div>`;
    if (found >= 0) back = { href: "/admin", title: "Tinjau", aside: `${index + 1} dari ${entries.length}` };
  }
  return layout({ title: "Antrian admin", active: "admin", admin: true, adminShell: { back }, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

// ---------- edit ----------

export function adminEditPage(item: ReviewItem, queue: ReviewItem[] = [], now = new Date(), canClose = false): string {
  const index = queue.findIndex((q) => q.id === item.id);
  const queued = index >= 0;
  const id = esc(item.id);
  const home = queued ? `/admin?id=${id}` : "/admin/data";
  const title = `Edit ${esc(item.name)}`;
  const number = (name: "lat" | "lon", label: string) =>
    `<div class="field"><label class="label" for="${name}">${label}</label><input id="${name}" name="${name}" type="number" step="any" class="input" value="${item[name]}" required /></div>`;
  const save = (label: string, publish: 0 | 1, variant: "primary" | "outline") =>
    `<button type="submit" name="publish" value="${publish}" class="btn" data-variant="${variant}">${label}</button>`;
  const form = `<form class="review" hx-post="/api/admin/workshops/${id}?next=${queued ? esc(nextAfter(queue, index)) : ""}" hx-ext="json-enc" hx-target="#toast" hx-swap="innerHTML" hx-sync="this:drop">
    <header>${queued ? `<h2>${title}</h2>` : `<h1>${title}</h1>`}<p>${item.source === "user" ? sentLine(item, now) : "Sumber: OpenStreetMap"}</p></header>
    <div class="review-media">
      <div class="edit-photo">${photoBlock(item)}
        ${blank(item.image_url) ? "" : `<label class="remove-photo"><input type="checkbox" name="remove_image" value="true" class="checkbox" />Hapus foto ini saat disimpan</label>`}
      </div>
      <div>
        <div class="review-map" data-map="picker" data-pin="ban-pin" data-zoom="17" data-draggable data-lat="${item.lat}" data-lon="${item.lon}"${nearData(item)} role="region" aria-label="Peta posisi bengkel"></div>
        <p class="field-hint">Geser pin atau klik peta kalau posisinya salah.</p>
        <p id="pick-note" class="field-hint" aria-live="polite"></p>
      </div>
    </div>
    <div class="edit-grid">
      ${field("name", "Nama bengkel", item.name, { required: true })}
      ${field("address", "Alamat", item.address ?? "")}
      ${field("city", "Kota", item.city ?? "")}
      ${field("district", "Kecamatan", item.district ?? "")}
      ${field("province", "Provinsi", item.province ?? "")}
      ${field("phone", "Telepon", item.phone ?? "", { type: "tel" })}
      ${field("whatsapp", "WhatsApp", item.whatsapp ?? "", { type: "tel" })}
      ${field("opening_hours", "Jam buka", item.opening_hours ?? "")}
      ${field("website", "Website", item.website ?? "", { hint: "Diawali https://" })}
      ${field("instagram", "Instagram", item.instagram ?? "")}
      ${number("lat", "Latitude")}
      ${number("lon", "Longitude")}
    </div>
    <fieldset class="edit-services"><legend>Layanan</legend>${SERVICE_LABELS.map(([key, label]) => checkbox(key, label, item[key])).join("")}</fieldset>
    <div class="review-actions">
      <button type="submit" name="publish" value="0" hidden></button><!-- Enter saves without publishing -->
      ${item.verified ? save("Simpan", 0, "primary") : save("Simpan &amp; tayangkan", 1, "primary") + save("Simpan saja", 0, "outline")}
      <a class="btn" data-variant="ghost" href="${home}" ${BOOST}>Batal</a>
    </div>
  </form>${canClose && item.verified ? `<button type="button" class="danger-link" data-dialog-open="close-dialog" aria-haspopup="dialog">Tandai tutup</button>
    ${confirmSheet("close-dialog", `Tandai ${item.name} tutup?`, CLOSE_TEXT,
      `<button type="button" class="btn" data-variant="destructive" data-dialog-close hx-post="/api/admin/workshops/${esc(item.id)}/close" hx-target="#toast">Tandai tutup</button>`,
      "Batal")}` : ""}`;
  const body = queued ? `<div class="queue-layout" data-view="review">${queueList(queue.map((row) => ({ id: row.id, created_at: row.created_at, item: row })), now, { currentId: item.id })}${form}</div>` : form;
  const back = { href: queued ? `/admin?id=${item.id}` : "/admin/data", title: "Edit", aside: queued ? `${index + 1} dari ${queue.length}` : "" };
  return layout({ title: `Edit ${item.name}`, active: queued ? "admin" : "data", admin: true, adminShell: { back }, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

// ---------- data table ----------

export interface AdminDataQuery {
  search?: string;
  verified?: string;
  source?: string;
  filter?: string;
  limit?: number;
  offset?: number;
  id?: string;
}

/** The filters in force, carried on every link so choosing a row does not lose them. */
function dataKeep(query: AdminDataQuery): URLSearchParams {
  const keep = new URLSearchParams();
  for (const key of ["search", "filter", "source"] as const) if (query[key]) keep.set(key, query[key]!);
  if (query.offset) keep.set("offset", String(query.offset));
  return keep;
}

export const DATA_PAGE = 20;

/** Previous and next page of the Data list. `rows` holds one more than a page when there is a next one. */
export function dataPager(rows: number, query: AdminDataQuery, oob = false): string {
  const offset = query.offset ?? 0;
  const link = (to: number, label: string) => {
    const params = dataKeep({ ...query, offset: to });
    return `<a class="btn" data-variant="outline" href="/admin/data${params.size ? `?${esc(params.toString())}` : ""}" ${BOOST}>${label}</a>`;
  };
  const prev = offset ? link(Math.max(0, offset - DATA_PAGE), "Sebelumnya") : "";
  const next = rows > DATA_PAGE ? link(offset + DATA_PAGE, "Berikutnya") : "";
  return `<nav id="data-pager" class="data-pager" aria-label="Halaman daftar"${oob ? ' hx-swap-oob="true"' : ""}>${prev || next ? `${prev}<span>Halaman ${Math.floor(offset / DATA_PAGE) + 1}</span>${next}` : ""}</nav>`;
}

const sourceName = (source: string) => (source === "user" ? "Pengguna" : source === "osm" ? "OpenStreetMap" : esc(source));

function dataRow(row: Workshop, query: AdminDataQuery, currentId?: string): string {
  const href = new URLSearchParams(dataKeep(query));
  href.set("id", row.id);
  const address = shortAddress(row);
  const missing = missingFields(row).join(", ");
  return `<li data-id="${esc(row.id)}"><a class="queue-item" href="/admin/data?${esc(href.toString())}"${row.id === currentId ? ' aria-current="true"' : ""} ${BOOST}><span class="queue-text">
      <span class="queue-name">${esc(row.name)}</span>
      <span>${address ? esc(address) : "Alamat kosong"}</span>
      <span class="queue-time">${missing ? `Kosong: ${missing}` : "Lengkap"} · ${sourceName(row.source)}</span>
      ${row.verified ? "" : `<span class="flags"><span class="flag">Belum tayang</span></span>`}
    </span></a></li>`;
}

export function adminDataList(rows: Workshop[], query: AdminDataQuery = {}, currentId?: string): string {
  if (!rows.length) return `<li class="queue-empty">Tidak ada data yang cocok.</li>`;
  return rows.slice(0, DATA_PAGE).map((row) => dataRow(row, query, currentId)).join("");
}

function dataPanel(item: ReviewItem, query: AdminDataQuery): string {
  const id = esc(item.id);
  const back = esc(encodeURIComponent(dataKeep(query).toString()));
  const edit = (variant: "primary" | "outline") => `<a class="btn" data-variant="${variant}" href="/admin/workshops/${id}/edit" ${BOOST}>Edit</a>`;
  const actions = item.verified ? edit("primary")
    : item.source === "user" ? `<a class="btn" data-variant="primary" href="/admin?id=${id}" ${BOOST}>Tinjau</a>${edit("outline")}`
    : `<button type="button" class="btn" data-variant="primary" hx-post="/api/admin/submissions/${id}/publish?kembali=${back}" hx-target="#toast" hx-disabled-elt="this">Tayangkan</button>${edit("outline")}`;
  return `<section class="review" aria-labelledby="review-title">
    <header><h2 id="review-title">${esc(item.name)}</h2><p>${item.verified ? "Tayang" : "Belum tayang"} · ${sourceName(item.source)}</p></header>
    <div class="review-media">
      ${photoBlock(item)}
      <div class="review-map" data-map="review" data-lat="${item.lat}" data-lon="${item.lon}"${nearData(item)} role="region" aria-label="Peta posisi bengkel"></div>
    </div>
    <p>${mapsLink(item, "Buka di Google Maps")}</p>
    ${reviewData(item)}
    <div class="review-foot">
      <div class="review-actions">${actions}</div>
      ${item.verified ? `<button type="button" class="danger-link" data-dialog-open="unpublish-${id}" aria-haspopup="dialog">Batalkan terbit</button>` : ""}
    </div>
    ${item.verified ? confirmSheet(`unpublish-${item.id}`, `Batalkan terbit ${item.name}?`, UNPUBLISH_TEXT,
      `<button type="button" class="btn" data-variant="destructive" data-dialog-close hx-post="/api/admin/workshops/${id}/unpublish?kembali=${back}" hx-target="#toast">Batalkan terbit</button>`,
      "Biarkan tayang") : ""}
  </section>`;
}

const FILTERS: Array<[string, string]> = [
  ["", "Semua"], ["belum-tayang", "Belum tayang"], ["tanpa-nomor", "Tanpa nomor"], ["tanpa-foto", "Tanpa foto"], ["alamat-kosong", "Alamat kosong"], ["tanpa-kota", "Tanpa kota"], ["tanpa-jam", "Tanpa jam buka"],
];
const SOURCES: Array<[string, string]> = [["", "Semua sumber"], ["user", "Pengguna"], ["osm", "OpenStreetMap"]];

export function adminAllDataPage(rows: Workshop[], query: AdminDataQuery, done?: string, counts?: Record<string, number>, selected?: ReviewItem | null): string {
  const chips = FILTERS.map(
    ([value, label]) => `<label class="chip"><input type="radio" name="filter" value="${value}"${(query.filter ?? "") === value ? " checked" : ""} /><span>${label}${counts ? ` (${counts[value] ?? 0})` : ""}</span></label>`,
  ).join("");
  // Without a choice, wide screens preview the first row and narrow screens show the list alone.
  const body = `${flash(done)}<div class="queue-layout" data-view="${query.id && selected ? "review" : "list"}">
    <section class="queue-list" aria-label="Daftar bengkel">
      <header class="queue-head"><div><h1>Data bengkel</h1><p>Temukan data yang bolong</p></div></header>
      <form class="data-filters" hx-get="/api/admin/workshops" hx-target="#data-list" hx-swap="innerHTML" hx-sync="closest form:replace" hx-trigger="submit, change">
        <input name="search" type="search" class="input data-search" value="${esc(query.search ?? "")}" placeholder="Nama, alamat, atau kota" aria-label="Cari nama, alamat, atau kota" />
        <fieldset class="chips"><legend class="sr-only">Saring data</legend>${chips}</fieldset>
        <select name="source" class="select" aria-label="Filter sumber">${SOURCES.map(([v, label]) => `<option value="${v}"${(query.source ?? "") === v ? " selected" : ""}>${label}</option>`).join("")}</select>
      </form>
      <ul id="data-list" class="queue-cards">${adminDataList(rows, query, selected?.id)}</ul>
      ${dataPager(rows.length, query)}
    </section>
    ${selected ? dataPanel(selected, query) : ""}
  </div>`;
  const back = query.id && selected ? { href: `/admin/data?${dataKeep(query)}`, title: "Bengkel" } : undefined;
  return layout({ title: "Data admin", active: "data", admin: true, adminShell: { back }, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}

// ---------- history (F9) ----------

const ACTIONS: Record<string, string> = {
  publish: "Menayangkan", unpublish: "Membatalkan terbit", edit: "Mengubah", edit_publish: "Mengubah dan menayangkan",
  apply_change: "Menerapkan usulan", merge: "Menggabungkan", reject: "Menolak", close: "Menandai tutup", delete: "Menghapus", revert: "Mengembalikan",
};
const COLUMNS: Record<string, string> = {
  name: "Nama", lat: "Latitude", lon: "Longitude", address: "Alamat", city: "Kota", district: "Kecamatan", province: "Provinsi",
  phone: "Telepon", whatsapp: "WhatsApp", website: "Website", instagram: "Instagram", opening_hours: "Jam buka", image_url: "Foto",
  verified: "Tayang", status: "Status", ...Object.fromEntries(SERVICE_LABELS),
};

/** Master and detail, as the queue: the changes on the left, one of them opened on the right. */
export function adminHistoryPage(entries: LogEntry[], done?: string, id?: string, now = new Date()): string {
  const shown = (key: string, value: unknown) => {
    if (value === null || value === undefined || value === "") return noData("Kosong");
    if (key === "verified" || SERVICE_LABELS.some(([service]) => service === key)) return value ? "ya" : "tidak";
    return esc(String(value));
  };
  const who = (entry: LogEntry) => `${esc(relativeTime(entry.created_at, now))} · ${esc(entry.actor_email ?? "Password bersama")}`;
  const action = (entry: LogEntry) => ACTIONS[entry.action] ?? esc(entry.action);
  const row = (entry: LogEntry, current: boolean) => `<li data-id="${esc(entry.id)}"><a class="queue-item" href="/admin/riwayat?id=${esc(entry.id)}"${current ? ' aria-current="true"' : ""} ${BOOST}><span class="queue-text">
      <span class="queue-name">${esc(entry.name)}</span>
      <span>${action(entry)}</span>
      <span class="queue-time">${who(entry)}</span>
    </span></a></li>`;
  const panel = (entry: LogEntry) => {
    // Timestamps that only follow another change say nothing on their own.
    const keys = entry.after ? Object.keys(entry.before).filter((key) => key in COLUMNS && entry.before[key] !== entry.after![key]) : [];
    const changes = keys.map((key) => `<li><strong>${COLUMNS[key]}</strong>
      <dl><div><dt>Sebelum</dt><dd>${shown(key, entry.before[key])}</dd></div><div><dt>Sesudah</dt><dd>${shown(key, entry.after![key])}</dd></div></dl></li>`).join("");
    return `<section class="review" aria-labelledby="review-title">
      <header><h2 id="review-title">${esc(entry.name)}</h2><p>${action(entry)}, ${who(entry)}</p></header>
      ${entry.after ? `<p><a class="back-link" href="/admin/workshops/${esc(entry.entity_id)}/edit" ${BOOST}>Buka bengkel ini</a></p>` : "<p>Bengkel ini sudah dihapus permanen dan tidak bisa dikembalikan.</p>"}
      ${keys.length ? `<fieldset class="change-list"><legend>Yang berubah</legend><ul>${changes}</ul></fieldset>
      <div class="review-foot"><div class="review-actions">
        <button type="button" class="btn" data-variant="primary" hx-post="/api/admin/riwayat/${esc(entry.id)}/revert" hx-target="#toast" hx-disabled-elt="this">Kembalikan nilai lama</button>
      </div></div>` : ""}
    </section>`;
  };
  const found = entries.find((entry) => entry.id === id);
  const selected = found ?? entries[0];
  const head = `<header class="queue-head"><div><h1>Riwayat</h1><p>${entries.length ? `${entries.length} perubahan terakhir` : "Belum ada perubahan tercatat."}</p></div></header>`;
  const body = `${flash(done)}${selected
    ? `<div class="queue-layout" data-view="${found ? "review" : "list"}">
      <section class="queue-list" aria-label="Daftar perubahan">${head}<ul class="queue-cards">${entries.map((entry) => row(entry, entry === selected)).join("")}</ul></section>
      ${panel(selected)}
    </div>`
    : `<section class="queue-list">${head}</section>`}`;
  const back = found ? { href: "/admin/riwayat", title: "Perubahan" } : undefined;
  return layout({ title: "Riwayat", active: "history", admin: true, adminShell: { back }, bodyClass: "flex min-h-screen flex-col" }, body);
}

// ---------- data quality (F10) ----------

const GAPS = [["kota", "tanpa-kota", "Tanpa kota"], ["nomor", "tanpa-nomor", "Tanpa nomor"], ["jam", "tanpa-jam", "Tanpa jam buka"], ["foto", "tanpa-foto", "Tanpa foto"], ["alamat", "alamat-kosong", "Alamat kosong"]] as const;
const MERGE_TEXT = "Kolom yang kosong diisi dari entri satunya, ulasannya ikut pindah, dan entri satunya hilang dari peta. Ulasan yang sudah pindah tidak bisa dikembalikan.";

const pairKey = (pair: Pair) => `${pair.a.id}_${pair.b.id}`;

export function adminQualityPage(data: Quality, done?: string, id?: string): string {
  const gaps = [...GAPS].sort((x, y) => data.missing[y[0]] - data.missing[x[0]]).filter(([key]) => data.missing[key] > 0);
  const chips = gaps.length ? `<p class="kinds-title">Kosong di ${data.published} bengkel tayang</p><nav class="queue-kinds" aria-label="Data kosong">${gaps.map(([key, filter, label]) =>
    `<a href="/admin/data?filter=${filter}" ${BOOST}>${label} (${data.missing[key]})</a>`).join("")}</nav>` : "";
  const head = `<header class="queue-head"><div><h1>Kualitas data</h1><p>${data.pairs.length} pasangan mungkin ganda</p></div></header>${chips}`;
  const row = (pair: Pair, current: boolean) => `<li><a class="queue-item" href="/admin/kualitas?id=${esc(pairKey(pair))}"${current ? ' aria-current="true"' : ""} ${BOOST}><span class="queue-text">
      <span class="queue-name">${esc(pair.a.name)}</span>
      <span>${pair.sameName ? "" : `dan ${esc(pair.b.name)} · `}berjarak ${pair.meters} m</span>
      ${pair.sameName ? `<span class="flags"><span class="flag">Nama sama</span></span>` : ""}
    </span></a></li>`;
  const panel = (pair: Pair) => {
    const { a, b } = pair;
    const value = (text: string | null) => (text ? esc(text) : noData("Kosong"));
    const fields: Array<[string, (one: PairEntry) => string]> = [
      ["Nama", (one) => esc(one.name)], ["Alamat", (one) => value(one.address)], ["Nomor", (one) => value(one.phone)],
      ["Jam buka", (one) => value(one.hours)], ["Foto", (one) => value(one.photo ? "Ada" : null)], ["Sumber", (one) => sourceName(one.source)],
    ];
    const keep = (into: PairEntry, from: PairEntry, which: string) => {
      const dialog = `merge-${into.id}-${from.id}`;
      return `<button type="button" class="btn" data-variant="outline" data-dialog-open="${esc(dialog)}" aria-haspopup="dialog">Pertahankan ${which}</button>
        ${confirmSheet(dialog, `Pertahankan ${into.name} (${which})?`, MERGE_TEXT,
          `<button type="button" class="btn" data-variant="destructive" data-dialog-close hx-post="/api/admin/merge/${esc(into.id)}/${esc(from.id)}" hx-target="#toast">Gabungkan</button>`, "Batal")}`;
    };
    const open = (one: PairEntry, which: string) => `<a class="back-link" href="/admin/workshops/${esc(one.id)}/edit" ${BOOST}>Buka ${which}</a>`;
    return `<section class="review" aria-labelledby="review-title">
      <header><h2 id="review-title">${esc(a.name)}</h2><p>${pair.sameName ? "Nama sama" : "Nama beda"}, berjarak ${pair.meters} m. Toko berbeda bisa bersebelahan: cek dulu.</p></header>
      <div class="review-map" data-map="review" data-lat="${a.lat}" data-lon="${a.lon}" data-near-name="${esc(b.name)}" data-near-lat="${b.lat}" data-near-lon="${b.lon}" role="region" aria-label="Peta kedua entri"></div>
      <p>${open(a, "kiri")} · ${open(b, "kanan")} · ${mapsLink(a, "Google Maps")}</p>
      <fieldset class="change-list"><legend>Bandingkan</legend><ul>${fields.map(([label, show]) => `<li><strong>${label}</strong>
        <dl><div><dt>Kiri</dt><dd>${show(a)}</dd></div><div><dt>Kanan</dt><dd>${show(b)}</dd></div></dl></li>`).join("")}</ul></fieldset>
      <div class="review-foot"><div class="review-actions">${keep(a, b, "kiri")}${keep(b, a, "kanan")}</div></div>
    </section>`;
  };
  const found = data.pairs.find((pair) => pairKey(pair) === id);
  const selected = found ?? data.pairs[0];
  const body = `${flash(done)}${selected
    ? `<div class="queue-layout" data-view="${found ? "review" : "list"}">
      <section class="queue-list" aria-label="Daftar pasangan">${head}<ul class="queue-cards">${data.pairs.map((pair) => row(pair, pair === selected)).join("")}</ul></section>
      ${panel(selected)}
    </div>`
    : `<section class="queue-list">${head}<p>Tidak ada dua bengkel tayang dalam ${DUPLICATE_METERS} m.</p></section>`}`;
  const back = found ? { href: "/admin/kualitas", title: "Bandingkan" } : undefined;
  return layout({ title: "Kualitas data", active: "quality", admin: true, adminShell: { back }, maps: true, bodyClass: "flex min-h-screen flex-col" }, body);
}
