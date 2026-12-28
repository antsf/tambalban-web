# Status dan next step (27 Des 2026)

Potret pada tanggal itu; rencana dan kriteria ada di [`refresh-plan.md`](refresh-plan.md).

## Sudah beres

| Bagian | Isi | PR web |
|---|---|---|
| Tahap 0–6 | Gaya, admin, PWA, peta dan cari, daftar dan detail, tambah dan profil, ajakan aplikasi (iklan mati) | #11–#17 |
| Data dan lokasi | Kota dari titik, backfill 427 baris, antrean Nominatim, batas percobaan login | #21–#23 |
| F5 usulkan perubahan | Data, pin, tutup, ganda; `/api/v2` untuk usulan | #24–#26, #28 |
| M2, M5a, M5 | Service layer, `status`, akun admin, antrean, Riwayat, Kualitas data, gabung ganda | #27, #29–#33 |
| Admin, tampilan | Semua halaman mengikuti Antrian; posisi gulir tetap, toast, Data 20 per halaman, tombol Ke atas | #34, #35 |
| Data produksi | Migrasi D1 0001–0006; 26 salinan persis impor OSM ditolak | - |
| Android | Layar usulan perubahan (belum pernah dijalankan di HP) | tambalban #31 |

## Menunggu operator

- Cek bisa masuk `/admin` dengan akun admin di produksi, lalu merge #36 (mematikan password admin bersama).
- Coba admin di produksi sesudah #34 dan #35; sejauh ini diuji di lokal saja.
- Keputusan versi: web 0.3.0 (disetujui 2026-12-28; tag belum dibuat). Android 1.1.0, usul 1.2.0.

## Belum

- Android: `TAMBALBAN_API_URL=https://tambalban.dpdns.org` untuk build rilis (belum ada di `local.properties` Mac ini),
  uji di HP, rilis Play.
- Cek situs dari XL, Telkomsel, Indosat, Tri (belum ada catatan hasil).
- Pembaca layar, HP asli dan PWA terpasang; keadaan offline/memuat/gagal di produksi; satu temuan axe lama pada penanda kluster.
- Anggaran performa di Fast 4G untuk M3 belum dicatat lolos.
- `/api/v2/admin/*` untuk aplikasi: belum dibuat.
- M6 lepas Supabase: mulai sesudah aplikasi Android di API D1 tayang minimal dua minggu.
- Domain `dpdns.org` gratis: perpanjangan manual; rencananya domain berbayar sebelum rilis Play.
- Catatan keamanan lama di vault (password keystore, Google API key di riwayat git): belum diverifikasi sudah ditangani.

## Next step (urut)

| # | Langkah | Siapa |
|---|---|---|
| 1 | Masuk dengan akun admin di produksi, merge #36 | Operator |
| 2 | Coba admin dan situs publik di HP asli, catat yang salah | Operator; perbaikan oleh Claude |
| 3 | Putuskan versi, rilis web | Operator; CHANGELOG oleh Claude |
| 4 | Isi URL API, pasang build Android di HP, uji usulan perubahan | Operator dan Claude |
| 5 | Domain berbayar, cek empat operator | Operator |
| 6 | Rilis Play | Operator |
| 7 | M6, dua minggu sesudah langkah 6 | Claude, izin operator untuk produksi |
