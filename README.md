# PriesstessTL Desktop

Aplikasi desktop lokal untuk menerjemahkan halaman manga Jepang ke Bahasa Indonesia.
UI dibuat dengan Vue 3 + Vite dan dibungkus sebagai aplikasi Windows memakai Tauri v2.
Visualnya mengambil inspirasi dari workflow. gelap, fokus ke kanvas, dan panel
alat yang ringkas.

## Prinsip aplikasi

- Deteksi posisi bubble dilakukan lokal di laptop menggunakan Koharu YOLO.
- Hanya crop bubble kecil yang dikirim ke Gemini Vision untuk membaca dan menerjemahkan teks.
- Gemini memakai **BYOK (Bring Your Own Key)**: pengguna memasukkan API key sendiri.
- Tidak ada API key milik pembuat yang ditanamkan di dalam installer.

## Menjalankan saat pengembangan

```powershell
npm install
npm run tauri dev
```

## Membuat installer Windows

```powershell
npm run tauri build
```

Installer akan dibuat di:

```text
src-tauri/target/release/bundle/
```

## Alur terjemahan

1. Klik **Detect** untuk menjalankan deteksi bubble lokal.
2. Setiap bubble di-crop menjadi JPEG kecil.
3. Crop dikirim berurutan ke Gemini Vision bersama API key milik pengguna.
4. Gemini mengembalikan teks Jepang dan terjemahan Indonesia dalam JSON.
5. Original dan preview terjemahan diperbarui langsung per bubble.

## Tutorial

Saat pertama kali dibuka, aplikasi menampilkan tutorial 5 langkah. Tutorial bisa diulang dari **Settings → Tutorial**.

## Lisensi Supporter

Lisensi dibeli di [daikantl.my.id](https://daikantl.my.id) dan disimpan di database Cloudflare D1 milik website
(skema dan query ada di repo website: `migrations/0001_init.sql`, `worker/index.js`).

1. **Settings → License**, tempel key `DAIKAN-XXXX-XXXX-XXXX`, klik **Aktivasi**.
2. Aplikasi memanggil `POST https://daikantl.my.id/api/license/verify` dan menyimpan hasilnya di perangkat.
3. Setiap kali dibuka, aplikasi mengecek ulang. Kalau offline, status Supporter tetap berlaku **7 hari** sejak cek terakhir.

Fitur Supporter saat ini: terjemahkan banyak halaman sekaligus (tombol terjemahkan semua halaman).
Mode Free tetap bisa Detect + terjemah per halaman tanpa batas.

URL API bisa diganti untuk pengujian lokal lewat `VITE_LICENSE_API` (misal `http://127.0.0.1:8787/api/license/verify`).
Logika lisensi ada di `src/services/license.js`, dites di `tests/license.test.js`.

## Status saat ini

Fondasi UI, upload gambar, preview, pengaturan Gemini BYOK, dan konfigurasi Tauri
sudah tersedia, termasuk deteksi Koharu lokal, Gemini Vision crop translation,
typesetting, multi-page workflow, dan export PNG/JPEG/WebP.
