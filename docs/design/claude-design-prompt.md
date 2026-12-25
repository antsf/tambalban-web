# Prompt Claude Design: TambalBan web + Android

Salin semua di bawah garis ini.

---

Rancang ulang tampilan TambalBan, pencari tukang tambal ban di Indonesia, untuk dua platform:
web dan aplikasi Android. Keduanya harus terasa satu produk.

## Pengguna dan situasi

Pengendara motor yang bannya bocor. Berdiri di pinggir jalan, siang terik atau malam, satu tangan,
HP kelas menengah ke bawah, data seluler lambat, sedang panik atau terburu-buru.
Tugas utamanya cuma: temukan bengkel terdekat, lalu telepon atau jalan ke sana.
Tugas kedua (jarang): menambah lokasi bengkel, memberi ulasan.

Jenis layar: eksplorasi peta dan daftar, bukan landing page. Jangan buat hero marketing.

## Arah visual

Lembut, diambil dari papan tambal ban pinggir jalan: tetap hitam dan kuning, tapi tidak kaku.

- Bidang besar putih, termasuk latar halaman. JANGAN latar kuning.
- Kuning #FFC400 hanya untuk aksi utama (satu tombol kuning per layar) dan marker peta.
- Sudut: tombol, kolom isian, dan kartu 12px; tab header dan tombol Google Play 8px; label kecil 6px;
  foto kecil 10px; panel bawah di HP 20px di dua sudut atas; chip filter, penanda tab aktif, dan
  tombol mengambang bulat penuh.
- Garis tinta (#17181A) 2px untuk tombol, kolom cari, kartu penting, header, dan bottom nav. Kolom
  isian dan chip 1px #8A9096. Pemisah baris 1px #DADCE0.
- Bayangan (0 8px 24px rgba(25,28,29,.28)) hanya untuk yang mengambang. Tanpa bayangan keras;
  tombol yang ditekan cukup berubah warna.
- Judul, nama bengkel, angka jarak: Passion One 700 (OFL). Teks lain: font sistem.
- Motif milik produk ini: marker berbentuk ban, jarak dalam bentuk patok KM, logo ban.
- Hindari ciri desain generik: gradien ungu/biru, glassmorphism, label kecil huruf kapital
  berjarak, ikon dalam kotak di atas tiap judul, emoji.
- Warna ungu lama (#8A2BE2) di app Android diganti.

## Aksesibilitas (wajib, tunjukkan angkanya)

- Kontras teks minimal 7:1 untuk isi dan tombol (dibaca di bawah matahari).
- Target sentuh minimal 48dp (Android) / 44px (web). Telepon dan Rute minimal 52, aksi utama 56-60.
- Status tidak boleh dibedakan hanya dengan warna.
- Teks diperbesar sampai 200% tidak terpotong. Web tidak boleh geser horizontal di lebar 320px.
- Fokus keyboard terlihat (web). Setiap tombol punya nama yang jelas untuk TalkBack/screen reader,
  misalnya "Telepon Abadi Ban".
- Mode gelap wajib untuk Android (sudah ada tombol "Tema Gelap"), usulkan juga untuk web.
- Tanpa animasi hias; hormati reduced motion.

## Data apa adanya (desain harus kuat menghadapi ini)

- Beberapa ratus bengkel. Banyak tanpa alamat; sebagian "alamat" hanya koordinat.
- Banyak tanpa nomor telepon. Foto jarang ada. Ada nama kembar (dua "ABADI BAN").
- Jam buka sering kosong: jangan tampilkan status Buka/Tutup kalau jamnya tidak tercatat.
- Saat ratusan titik tampil sekaligus, marker harus digabung (cluster).
- Jangan menambah fitur yang tidak ada (booking, chat, harga, pelacakan montir) atau mengarang
  angka, rating, dan testimoni.

## Layar

Web: (1) beranda peta + daftar, (2) detail bengkel, (3) masuk dan daftar, (4) tambah bengkel.
Halaman admin cukup ikut token.

Android: (1) splash, (2) peta utama dengan bottom sheet "Tambal Ban Terdekat", "Lihat Semua",
dan tombol aksi mengambang, (3) overlay pencarian "Cari tambal ban...", (4) daftar semua bengkel,
(5) detail: foto, alamat, kota/provinsi, telepon, jam operasional, rating dan ulasan, tombol
Telepon dan Navigasi, (6) tambah bengkel: nama, alamat, kota, telepon, provinsi (opsional),
jam buka, latitude, longitude, foto (opsional), "Lokasi Saat Ini", "Kirim",
(7) masuk (ada "Lupa Password?") dan daftar akun, (8) profil: edit profil, tambah tambal ban,
tema gelap, beri rating, bagikan aplikasi, keluar, (9) edit profil.

State untuk tiap layar yang relevan: memuat, kosong, offline, gagal, izin lokasi ditolak,
tanpa telepon, tanpa alamat, nama sangat panjang.

## Iklan (Android)

Ada AdMob banner dan native. Beri label "Iklan", bedakan jelas dari daftar bengkel, jangan menutupi
peta atau aksi utama, dan beri jarak cukup dari tombol Telepon/Navigasi supaya tidak salah tekan.

## Batas teknis

- Web: HTML dirender server (Hono, Cloudflare Workers), Tailwind 3 + Basecoat, peta Leaflet
  dengan tile OpenStreetMap, JavaScript seminimal mungkin. Tanpa React, tanpa font CDN.
  Sumber token: docs/design/tokens.json.
- Android: Kotlin dengan XML Views (bukan Jetpack Compose), Material Components 1.11,
  peta osmdroid.
- Kalau repo terlampir, baca kodenya dulu. Kalau screenshot terlampir, itu kondisi sekarang.

## Cara kerja

1. Tanyakan dulu kalau ada yang belum jelas.
2. Buat 3 varian HANYA untuk beranda, masing-masing web 390px dan Android 360x800, berdampingan:
   A) dominan putih, B) dominan hitam, C) varian paling berani menurutmu, tetap patuh aturan di atas.
   Berhenti dan tunggu saya memilih.
3. Setelah saya pilih, kerjakan semua layar dan state, plus web desktop 1280px.
4. Akhiri dengan lembar komponen, tabel token (nama token web dan padanan colors.xml/themes
   Android), rasio kontras tiap pasangan warna, dan catatan serah terima untuk Claude Code.

Semua teks antarmuka dalam bahasa Indonesia yang singkat dan sehari-hari.
