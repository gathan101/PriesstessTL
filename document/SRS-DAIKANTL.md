# Software Requirements Specification (SRS)
## DaikanTL — Manga Translator Desktop & Portal
**Tugas Besar Mata Kuliah Implementasi dan Perancangan Perangkat Lunak**

- **Penyusun:** Gathan Gafarrel Aqilla (11241032)
- **Institusi:** Institut Teknologi Kalimantan
- **Tahun:** 2026
- **Status:** Revisi Arsitektur Hybrid (Desktop Engine + Web Portal)

---

## 1. Pendahuluan

### 1.1 Latar Belakang
Proses penerjemahan komik Jepang (manga) ke Bahasa Indonesia oleh kelompok penerjemah independen (scanlator) membutuhkan beberapa tahap berulang: mendeteksi balon percakapan, membaca teks kanji/kana, menerjemahkan dialog dengan gaya percakapan yang wajar, menghapus teks asli, dan menata ulang teks terjemahan ke dalam balon teks. Proses manual ini dapat memakan waktu berjam-jam untuk satu bab.

Penerjemah mesin berbasis teks umumnya menghasilkan dialog kaku dan kehilangan nuansa percakapan. Di sisi lain, layanan komersial berbasis server membutuhkan biaya komputasi besar dan menimbulkan kekhawatiran privasi atas berkas yang diunggah.

DaikanTL dibangun dengan arsitektur hybrid:
1. **Aplikasi Desktop (Tauri v2 + Rust + Vue 3):** menjalankan deteksi balon secara lokal di perangkat pengguna, memotong balon teks, menerjemahkan dialog percakapan menggunakan Gemini Vision berbasis BYOK (Bring Your Own Key), melakukan typesetting otomatis, dan menyediakan kanvas editor split-view.
2. **Web Portal (Landing, Auth, Pembayaran):** menyediakan gerbang pendaftaran akun, unduhan installer, dan aktivasi paket Supporter/Premium untuk membuka fitur alur kerja lanjutan tanpa membebani server dengan pemrosesan gambar.

### 1.2 Rumusan Masalah
1. Bagaimana mengotomatisasi pendeteksian balon teks secara cepat dan mandiri di laptop pengguna tanpa ketergantungan server pemrosesan khusus?
2. Bagaimana menghasilkan terjemahan Bahasa Indonesia bergaya santai/scanlator yang otomatis tertata pas di dalam balon teks berbagai bentuk?
3. Bagaimana merancang model monetisasi lisensi (Free vs Supporter) yang berkelanjutan tanpa menimbulkan biaya komputasi server per halaman?

### 1.3 Tujuan
1. Membangun aplikasi desktop Windows berbasis Tauri v2 untuk deteksi balon lokal, terjemahan Gemini multimodal, auto-typesetting, dan ekspor.
2. Membangun portal web ringkas untuk registrasi, login, pengunduhan installer resmi, dan transaksi pembayaran lisensi Supporter.
3. Mengurangi waktu pengerjaan satu halaman komik menjadi hitungan detik dengan dukungan alur kerja multi-halaman.
4. Menerapkan pemisahan hak akses fitur antara pengguna Tamu (Free) dan pendukung berlisensi (Supporter).

---

## 2. Deskripsi Umum Sistem

### 2.1 Perspektif Sistem
DaikanTL terdiri dari dua subsistem utama yang saling melengkapi:
- **Client Desktop:** Berjalan di Windows 10/11 menggunakan WebView2 dan runtime Rust. Bertanggung jawab atas seluruh pemrosesan gambar, inferensi model deteksi ONNX lokal, komunikasi langsung ke Google Gemini API, manipulasi DOM kanvas, dan penulisan berkas lokal melalui dialog sistem operasi.
- **Web Portal:** Layanan web terpisah untuk autentikasi pengguna, penyediaan berkas rilis installer, integrasi payment gateway, dan penerbitan kunci lisensi digital (license key).

Sistem tidak menyimpan gambar komik pengguna di server basis data mana pun.

Basis data web portal menggunakan **Cloudflare D1 (SQLite)** yang terhubung ke Cloudflare Worker. Basis data ini hanya menyimpan data transaksi (`orders`) dan lisensi (`licenses`). Aplikasi desktop tidak mengakses basis data secara langsung, melainkan melalui endpoint `POST /api/license/verify`.

```text
[ Pengguna ]
   │
   ├─► [ Web Portal ] ──► [ Payment Gateway ]
   │      │ (Regis, Login, Bayar)      │
   │      ▼                            ▼
   │   Download Installer      Terbitkan Lisensi
   │
   └─► [ Desktop App (DaikanTL) ]
          │ (BYOK API Key & License Key)
          ├─► ONNX Runtime WebAssembly (Deteksi Balon Lokal)
          ├─► Google Gemini API (Multimodal Vision OCR + Terjemah)
          └─► File System Lokal (Simpan Gambar Hasil)
```

### 2.2 Model Hak Akses Fitur (Tiering)

| Fitur Editor & Alur Kerja | Guest / Free Plan | Supporter Plan |
|---|:---:|:---:|
| Speech Bubble Detection (YOLO Lokal) | Enabled | Enabled |
| Dual / Single Viewport Editor | Enabled | Enabled |
| Custom Font Presets & Typography Styling | Enabled | Enabled |
| Full App Configuration & Prompt Editing | Enabled | Enabled |
| Terjemahan per Balon / per Halaman | Enabled | Enabled |
| Ekspor Single Page (PNG, JPEG, WebP) | Enabled | Enabled |
| Custom Naming Template (`{nama}_{page:03}`) | Enabled | Enabled |
| Page Management (Reorder, Delete, Add Pages) | Disabled | Enabled |
| Multi-Page Batch Translation Otomatis | Disabled | Enabled |
| Batch Publishing (Semua Halaman Sekaligus) | Disabled | Enabled |
| Ekspor Multi-Format Arsip (CBZ & PDF) | Disabled | Enabled |

*Catatan: Sistem tidak menyediakan maupun mengadopsi format proyek berpemilik (.chi/.dktl) demi kesederhanaan dan portabilitas berkas standar gambar.*

### 2.3 Karakteristik Pengguna
1. **Pengguna Free (Guest):** Pembaca atau penerjemah kasual yang memakai aplikasi desktop dengan API key pribadi untuk menerjemahkan halaman demi halaman secara manual tanpa biaya langganan.
2. **Pengguna Supporter:** Scanlator aktif yang membeli lisensi bulanan melalui portal web untuk mempercepat alur kerja bab penuh (batch translate, batch export CBZ/PDF, dan kelola urutan halaman).
3. **Administrator:** Pengelola portal web untuk pemantauan transaksi dan status lisensi.

### 2.4 Batasan Sistem
1. Aplikasi desktop beroperasi pada sistem operasi Windows 10/11 64-bit dengan Microsoft Edge WebView2 Runtime.
2. Pengguna wajib menyediakan API key Gemini pribadi (Bring Your Own Key).
3. Deteksi balon teks dioptimalkan untuk manga hitam-putih tulisan Jepang standar; teks tangan artistik di luar balon membutuhkan penandaan manual (Shape Tool).
4. Penutupan teks asli menggunakan solid ellipse/rectangle mask; rekonstruksi latar belakang kompleks (inpainting) tidak dicakup dalam rilis ini.
5. Sesi desktop bersifat sementara di memori; menutup jendela aplikasi tanpa mengekspor hasil akan mengosongkan kanvas kerja.

---

## 3. Kebutuhan Fungsional (Functional Requirements)

### 3.1 Portal Web & Manajemen Akun
- **FR-01:** Portal web harus menyediakan formulir registrasi akun menggunakan email unik dan kata sandi minimal 8 karakter.
- **FR-02:** Portal web harus memvalidasi format input registrasi dan menolak alamat email yang telah terdaftar.
- **FR-03:** Portal web harus menyediakan fitur otentikasi login menggunakan email dan kata sandi yang valid.
- **FR-04:** Portal web harus mengamankan sesi pengguna menggunakan token berbasis cookie HTTP-Only.
- **FR-05:** Portal web harus menyediakan halaman unduhan yang menyajikan berkas installer desktop resmi bagi pengguna yang telah masuk log.

### 3.2 Transaksi & Lisensi Supporter
- **FR-06:** Portal web harus menyediakan katalog langganan paket Supporter dengan rincian benefit alur kerja lanjutan.
- **FR-07:** Portal web harus membuat sesi tagihan pembayaran melalui payment gateway resmi (Midtrans/Xendit/Stripe).
- **FR-08:** Portal web harus memverifikasi status pembayaran langsung ke payment gateway dari sisi server (bukan mempercayai callback browser) dan mencocokkan nominalnya dengan data pesanan di basis data.
- **FR-09:** Portal web harus menerbitkan kunci lisensi acak (`DAIKAN-XXXX-XXXX-XXXX`) dengan masa aktif sesuai paket (1 atau 3 bulan) dan menyimpannya di tabel `licenses` saat pembayaran berhasil.
- **FR-10:** Portal web harus menyediakan halaman dasbor profil yang menampilkan status paket aktif, masa berlaku, dan kunci lisensi pengguna.
- **FR-11:** Portal web harus menyediakan antarmuka API validasi lisensi yang dapat diakses oleh aplikasi desktop.

### 3.3 Aplikasi Desktop — Input & Manajemen Halaman
- **FR-12:** Desktop harus menyediakan dialog pembuka berkas lokal untuk memuat satu atau banyak gambar komik (PNG, JPEG, WebP).
- **FR-13:** Desktop harus menampilkan visualisasi kanvas split-workspace tersinkronisasi: panel kiri `ORIGINAL` dan panel kanan `TRANSLATED`.
- **FR-14:** Desktop harus menyinkronkan interaksi navigasi zoom (mouse wheel) dan pan (drag tombol tengah/kanan) antara kedua panel secara realtime.
- **FR-15:** Desktop harus menyediakan navigasi halaman (halaman sebelumnya, halaman berikutnya, indikator halaman aktif).
- **FR-16:** Desktop harus menyimpan data balon, koordinat, dan teks terjemahan secara terisolasi per halaman selama sesi berjalan.
- **FR-17 [Supporter]:** Desktop harus mengizinkan penataan ulang urutan halaman, penghapusan halaman tertentu, serta penambahan halaman baru ke dalam antrean dokumen.

### 3.4 Aplikasi Desktop — Deteksi Balon Lokal
- **FR-18:** Desktop harus memuat model inferensi Koharu YOLO26s berformat ONNX secara lokal menggunakan ONNX Runtime WebAssembly.
- **FR-19:** Desktop harus melakukan pra-pemrosesan citra (letterbox resize 1024×1024 dan normalisasi tensor RGB) sebelum deteksi dijalankan.
- **FR-20:** Desktop harus memfilter kelas keluaran model (`balloon`, `dialogue_text`) dengan ambang batas keyakinan (confidence threshold) yang dapat diatur pengguna (standar: 0.25).
- **FR-21:** Desktop harus melakukan deduplikasi deteksi menggunakan Non-Maximum Suppression (NMS IoU > 0.6) dan containment merge agar balon dan teks di dalamnya tidak menghasilkan dua kotak ganda.
- **FR-22:** Desktop harus menyimpan koordinat setiap balon teks dalam format persentase normalisasi `[x%, y%, w%, h%]` terhadap resolusi asli gambar.
- **FR-23:** Desktop harus menyediakan Shape Tool manual (`A`) agar pengguna dapat menggambar bounding box baru secara bebas langsung di atas panel gambar.

### 3.5 Aplikasi Desktop — Terjemahan Gemini Vision (BYOK)
- **FR-24:** Desktop harus menyediakan menu pengaturan untuk menyimpan API key Google Gemini yang dimasukkan sendiri oleh pengguna.
- **FR-25:** Desktop harus menyediakan fitur uji konektivitas API key langsung ke endpoint Gemini.
- **FR-26:** Desktop harus menyediakan editor prompt kustom dan preset gaya bahasa (Casual Scanlator, Formal, Literal) yang tersimpan di penyimpanan lokal.
- **FR-27:** Desktop harus memotong citra setiap balon teks menjadi cuplikan JPEG kecil dengan bantalan (padding) 8% sebelum dikirim ke API Gemini.
- **FR-28:** Desktop harus mengirim cuplikan balon ke endpoint multimodal Gemini Vision dengan instruksi output terstruktur JSON `{ "original": "...", "translated": "..." }`.
- **FR-29:** Desktop harus mengabaikan penerjemahan efek suara gambar jika prompt mendeteksi indikator `SKIP`.
- **FR-30:** Desktop harus menerapkan mekanisme coba-ulang otomatis (retry) maksimal 3 kali dengan exponential backoff dan pembacaan header `Retry-After` saat menerima error rate-limit (HTTP 429/503).
- **FR-31 [Supporter]:** Desktop harus menyediakan tombol Batch Translation untuk memproses seluruh halaman dalam dokumen secara berurutan otomatis.

### 3.6 Aplikasi Desktop — Typesetting & Editor
- **FR-32:** Desktop harus menyediakan bilah editor bawah yang menampilkan ID balon terpilih, textarea edit terjemahan, toggle bentuk balon, dan toggle arah teks.
- **FR-33:** Desktop harus mengizinkan pengubahan teks terjemahan secara manual dengan pembaruan tampilan kanvas kanan seketika.
- **FR-34:** Desktop harus menghitung tata letak teks otomatis (auto-typeset) dengan aturan:
  - Seluruh teks dikonversi ke huruf kapital (UPPERCASE).
  - Algoritma pemenggalan kata greedy (word wrap) dalam batas 82% lebar kotak.
  - Pengecilan ukuran font otomatis dari batas atas hingga minimal 9px agar seluruh baris muat dalam 82% tinggi kotak.
  - Perataan tengah (center aligned) horizontal dan vertikal.
- **FR-35:** Desktop harus mendukung orientasi teks vertikal untuk balon komik memanjang.
- **FR-36:** Desktop harus menutup area teks asli pada kanvas kanan menggunakan masker putih solid berbentuk oval (untuk tipe balon) atau persegi panjang (untuk tipe teks bebas).

### 3.7 Aplikasi Desktop — Ekspor & Lisensi
- **FR-37:** Desktop harus menyediakan ekspor halaman aktif ke format PNG lossless, JPEG dengan slider kualitas kompresi, dan WebP.
- **FR-38:** Desktop harus mendukung template penamaan berkas keluaran menggunakan token `{nama}` dan `{page:03}`.
- **FR-39:** Desktop harus menyaring karakter terlarang sistem operasi (`\`, `/`, `:`, `*`, `?`, `"`, `<`, `>`, `|`, `..`) pada nama berkas sebelum disimpan.
- **FR-40:** Desktop harus membuka dialog native simpan berkas Windows untuk menentukan lokasi penyimpanan akhir.
- **FR-41 [Supporter]:** Desktop harus menyediakan ekspor massal seluruh halaman yang terbuka ke folder tujuan dalam sekali eksekusi.
- **FR-42 [Supporter]:** Desktop harus menyediakan opsi pengemasan seluruh halaman terjemahan menjadi satu berkas arsip komik CBZ atau dokumen multi-halaman PDF.
- **FR-43:** Desktop harus menyediakan antarmuka aktivasi kunci lisensi Supporter dan menyimpan status validasi secara lokal dengan toleransi luring (offline grace period) hingga 7 hari.

---

## 4. Kebutuhan Non-Fungsional (Non-Functional Requirements)

### 4.1 Kinerja & Efisiensi
- **NFR-01:** Inferensi deteksi balon lokal menggunakan ONNX Runtime WebAssembly pada citra resolusi 1080p harus selesai dalam waktu target ≤ 3 detik pada CPU laptop modern tanpa GPU diskrit.
- **NFR-02:** Konsumsi memori kerja aplikasi desktop dalam kondisi memuat 10 halaman komik tidak boleh melebihi 500 MB RAM.
- **NFR-03:** Ukuran paket installer desktop Windows (`.exe` NSIS) tidak boleh melebihi 15 MB.
- **NFR-04:** Portal web harus memuat halaman utama dan dasbor akun dalam waktu ≤ 2 detik pada koneksi internet standar.

### 4.2 Keamanan & Perlindungan Data
- **NFR-05:** Kata sandi akun pada portal web harus di-hash menggunakan algoritma standar industri (Argon2id atau bcrypt dengan salt).
- **NFR-06:** Seluruh pertukaran data antara klien dan web portal serta endpoint eksternal wajib menggunakan enkripsi saluran HTTPS/TLS 1.3.
- **NFR-07:** API key Gemini milik pengguna pada aplikasi desktop tidak boleh dikirimkan melalui parameter query URL (`?key=`), melainkan wajib diletakkan pada header HTTP `x-goog-api-key`.
- **NFR-08:** Aplikasi desktop wajib mengaktifkan Content Security Policy (CSP) ketat pada WebView2 dan membatasi koneksi keluar hanya ke domain yang diizinkan (`googleapis.com`, `huggingface.co`).
- **NFR-09:** Izin sistem berkas (capability `fs`) pada Tauri desktop harus dibatasi secara ketat hanya pada berkas yang dipilih eksplisit oleh pengguna melalui dialog native.
- **NFR-10:** Status transaksi hanya boleh diubah menjadi lunas setelah server memverifikasi status dan nominal pembayaran ke payment gateway menggunakan server key rahasia; nomor pesanan harus berupa UUID acak yang tidak dapat ditebak.
- **NFR-11:** Sistem tidak boleh menyimpan atau membuat salinan gambar komik milik pengguna pada infrastruktur server portal web.

### 4.3 Keandalan & Penanganan Kesalahan
- **NFR-12:** Kegagalan koneksi internet atau kuota API Gemini habis tidak boleh menyebabkan aplikasi desktop mengalami crash; sistem harus menampilkan pesan diagnostik yang informatif.
- **NFR-13:** Berkas model deteksi ONNX yang diunduh pertama kali harus diverifikasi menggunakan pencocokan checksum hash SHA-256 sebelum diinisialisasi ke memori.
- **NFR-14:** Fitur inti edisi Free (deteksi, edit manual, dan ekspor) harus dapat berjalan sepenuhnya secara luring tanpa koneksi internet (kecuali fungsi terjemahan otomatis Gemini).

### 4.4 Portabilitas & Antarmuka
- **NFR-15:** Desktop dirancang responsif terhadap resolusi layar minimal 900×620 piksel dengan tema gelap (dark mode) terstandarisasi.
- **NFR-16:** Portal web harus dapat diakses secara fungsional melalui penjelajah web modern (Google Chrome, Mozilla Firefox, Microsoft Edge, Safari).

---

## 5. Use Case Description

### UC-01: Pendaftaran Akun Web
- **Aktor:** Pengguna Web
- **Deskripsi:** Pengguna mendaftarkan akun baru di portal web DaikanTL.
- **Prakondisi:** Pengguna berada di halaman registrasi portal web.
- **Pascakondisi:** Akun tersimpan dengan status tier Guest (Free).
- **Alur Utama:**
  1. Pengguna memasukkan alamat email dan kata sandi baru.
  2. Pengguna menyetujui syarat layanan dan tanggung jawab hak cipta mandiri.
  3. Sistem memvalidasi keunikan email dan kekuatan kata sandi.
  4. Sistem menyimpan kredensial ber-hash dan mengalihkan pengguna ke halaman login.

### UC-02: Pembelian Lisensi Supporter
- **Aktor:** Pengguna Terdaftar, Payment Gateway
- **Deskripsi:** Pengguna meningkatkan hak akses ke tier Supporter melalui pembayaran online.
- **Prakondisi:** Pengguna telah login ke portal web.
- **Pascakondisi:** Kunci lisensi tersimpan di tabel `licenses` dengan masa berlaku sesuai paket (1 atau 3 bulan).
- **Alur Utama:**
  1. Pengguna memilih durasi langganan Supporter dan menekan tombol Beli.
  2. Sistem membuat tagihan pada payment gateway dan menampilkan antarmuka pembayaran (QRIS/Virtual Account/Kartu).
  3. Pengguna menyelesaikan pembayaran.
  4. Payment gateway melaporkan pembayaran sukses ke browser, lalu browser meminta lisensi ke server (`POST /api/license/claim`).
  5. Server menanyakan status transaksi ke payment gateway, mencocokkan nominal dengan tabel `orders`, menerbitkan license key ke tabel `licenses`, dan menampilkannya kepada pengguna.

### UC-03: Deteksi dan Terjemahan Balon Halaman
- **Aktor:** Pengguna Desktop, Google Gemini API
- **Deskripsi:** Pengguna memproses satu halaman komik dari deteksi balon hingga terjemahan otomatis.
- **Prakondisi:** Gambar halaman komik telah dimuat di kanvas desktop dan API key Gemini telah dikonfigurasi.
- **Pascakondisi:** Balon terdeteksi, teks diterjemahkan, dan tampilan kanvas terjemahan diperbarui.
- **Alur Utama:**
  1. Pengguna menekan tombol `Detect` pada toolbar.
  2. Sistem menjalankan model ONNX lokal, mendeteksi lokasi balon, dan melakukan deduplikasi NMS.
  3. Untuk setiap balon yang ditemukan, sistem memotong cuplikan gambar dan mengirimkannya ke Gemini Vision.
  4. Gemini mengembalikan JSON teks Jepang asli dan teks terjemahan Indonesia.
  5. Sistem melakukan auto-typesetting dan merender balon putih beserta teks terjemahan pada kanvas kanan.
- **Alur Alternatif:**
  - *A1 (Koneksi Terputus/Limit):* Sistem melakukan percobaan ulang hingga 3 kali. Jika tetap gagal, sistem menandai balon sebagai belum diterjemahkan tanpa menutup aplikasi.
  - *A2 (Balon Luput):* Pengguna mengaktifkan Shape Tool (`A`) dan menandai area baru secara manual.

### UC-04: Edit Teks dan Typesetting Manual
- **Aktor:** Pengguna Desktop
- **Deskripsi:** Pengguna menyesuaikan teks, bentuk balon, atau orientasi tulisan secara manual.
- **Prakondisi:** Balon teks telah terpilih pada panel kanvas.
- **Pascakondisi:** Tampilan kanvas diperbarui sesuai penyesuaian pengguna.
- **Alur Utama:**
  1. Pengguna memilih salah satu kotak balon pada kanvas.
  2. Sistem menampilkan teks terjemahan pada textarea editor bawah.
  3. Pengguna mengubah teks, mengubah bentuk oval/kotak, atau beralih ke orientasi vertikal.
  4. Sistem menghitung ulang ukuran font dan baris agar teks tetap berada dalam batas 82% area balon.

### UC-05: Ekspor Hasil Terjemahan
- **Aktor:** Pengguna Desktop
- **Deskripsi:** Pengguna menyimpan halaman komik hasil terjemahan ke media penyimpanan lokal.
- **Prakondisi:** Minimal satu halaman terjemahan telah selesai diproses.
- **Pascakondisi:** Berkas citra atau arsip tersimpan pada folder yang dipilih.
- **Alur Utama:**
  1. Pengguna menekan tombol `Export`.
  2. Pengguna menentukan format (PNG, JPEG, WebP), slider kualitas, serta pola nama berkas.
  3. Sistem memvalidasi nama berkas, membuat dialog native Windows Save File, dan menulis berkas biner ke disk.
- **Alur Alternatif (Supporter):**
  - *A1:* Pengguna memilih opsi Batch Export untuk menyimpan seluruh halaman sekaligus atau mengemasnya ke format `.cbz` / `.pdf`.

### UC-06: Aktivasi Lisensi Supporter di Desktop
- **Aktor:** Pengguna Desktop, API Portal Web
- **Deskripsi:** Pengguna mengaktifkan status Supporter pada aplikasi desktop menggunakan license key.
- **Prakondisi:** Pengguna memiliki license key valid dari portal web.
- **Pascakondisi:** Fitur Supporter (manajemen halaman, batch translate, batch export) terbuka.
- **Alur Utama:**
  1. Pengguna membuka tab lisensi pada menu Settings aplikasi desktop.
  2. Pengguna memasukkan license key dan menekan tombol Aktivasi.
  3. Desktop mengirimkan request verifikasi ke API portal web.
  4. Server mencari kunci pada tabel `licenses` di basis data D1 dan mengembalikan status (`active`, `expired`, `revoked`, atau `unknown`) beserta tanggal kedaluwarsa.
  5. Desktop menyimpan hasil verifikasi beserta waktu pengecekan secara lokal dan membuka fitur Supporter selama status `active`.
- **Alur Alternatif:**
  - 3a. Perangkat sedang luring: desktop memakai hasil verifikasi terakhir selama belum lewat 7 hari dari waktu pengecekan.
  - 4a. Status bukan `active`: desktop menampilkan status tersebut dan fitur Supporter tetap terkunci.

---

## 6. Matriks Keterlacutan (Traceability Matrix)

| ID Kebutuhan | Komponen Implementasi | Skenario Uji Terkait |
|---|---|---|
| FR-12, FR-15 | `src/App.vue` (loadFiles, showPage) | TC-06, TC-07 |
| FR-18 s.d FR-22 | `src/services/localEngine.js`, `src/services/detection.js` | TC-01, TC-02, TC-27 s.d TC-31 |
| FR-23 | `src/App.vue` (Shape Tool manual) | TC-03 |
| FR-24, FR-28, FR-30 | `src/services/gemini.js` (translateCropVision, retryBackoff) | TC-04, TC-14, TC-15 |
| FR-34, FR-35, FR-36 | `src/services/typesetting.js`, `App.vue` (typesetText, CSS) | TC-05, TC-16 s.d TC-26 |
| FR-37 s.d FR-40 | `src/App.vue` (exportResult, tauri dialog/fs) | TC-08 s.d TC-11 |
| NFR-07, NFR-09 | `src/services/gemini.js`, `src-tauri/capabilities/default.json` | Security Audit F-01, F-05 |
| NFR-14 | `src/services/localEngine.js` | TC-12 (Mode Offline) |
