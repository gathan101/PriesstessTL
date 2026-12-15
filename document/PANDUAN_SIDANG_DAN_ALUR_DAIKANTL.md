# Panduan Sidang, Cara Kerja, dan Tanya Jawab Teknis DaikanTL

Dokumen ini disusun untuk persiapan demonstrasi dan pertahanan tugas besar/proyek **DaikanTL (Manga Translator Desktop)**. Dokumen ini terbagi menjadi 3 bagian:
1. **Arsitektur & Alur Kerja Teknis Lengkap (End-to-End Pipeline)**
2. **Cheat Sheet Ringkas Presentasi (Format 3 Menit)**
3. **Daftar 50 Pertanyaan Dosen Penguji beserta Jawaban Siap Pakai**

---

# BAGIAN 1: ALUR KERJA & CARA KERJA SISTEM (TECHNICAL PIPELINE)

DaikanTL mengintegrasikan **model inferensi visi lokal (ONNX)** dan **Large Multimodal Model (LMM Gemini)** dalam satu aplikasi desktop berbasis **Tauri v2 (Rust + Vue 3)**.

```text
[ File Manga (PNG/JPG/WebP) ]
               │
               ▼
   [ 1. Ingestion & Pre-processing ] 
   - Normalisasi ke koordinat normal [0..100%]
   - Letterbox resize ke 1024x1024 tensor Float32 (RGB / 255.0)
               │
               ▼
   [ 2. Local AI Inference (WASM) ]
   - ONNX Runtime WebAssembly (koharu-yolo26s-seg)
   - Eksekusi lokal tanpa koneksi internet (1-3 detik)
   - Threshold confidence 0.25 (filter frame/panel)
               │
               ▼
   [ 3. Post-Processing & Deduplikasi ]
   - Non-Maximum Suppression (IoU > 0.6)
   - Containment Merge (balon menyerap teks dalam dirinya)
   - Hasil: Array BBox unik [x, y, w, h] dalam %
               │
               ▼
   [ 4. Dynamic Cropping & Multimodal OCR-Translate ]
   - Canvas memotong balon dengan padding aman 8% (JPEG q=0.92)
   - Kirim base64 ke Google Gemini Vision (gemini-3.1-flash-lite)
   - System Prompt Scanlator (Bahasa santai, penanganan SFX: SKIP)
   - Retry logic: Exponential backoff (1s, 2s, 4s) untuk 429/503
   - Output: JSON terstruktur { "original": "...", "translated": "..." }
               │
               ▼
   [ 5. Auto-Typesetting & Pure Logic Layout ]
   - Konversi teks ke UPPERCASE
   - Greedy word-wrap dalam batas 82% lebar kotak
   - Pengecilan ukuran font iteratif (42px -> 9px) sampai tinggi <= 82%
   - Center alignment vertikal & horizontal
               │
               ▼
   [ 6. Dual-Viewport Live Rendering & Editor ]
   - Panel Kiri (ORIGINAL): Gambar asli + bounding box interaktif
   - Panel Kanan (TRANSLATED): Gambar asli ditutup solid mask (oval/rect)
     lalu digambar teks terjemahan di atasnya
   - Bottom Editor Bar: Koreksi terjemahan manual, toggle bentuk/orientasi
               │
               ▼
   [ 7. Native File Exporting ]
   - Canvas dirender pada resolusi asli gambar penuh
   - Dialog simpan native OS (Tauri dialog plugin)
   - Ekspor format PNG lossless, JPEG (kualitas slider), atau WebP
```

---

## Rincian Teknis per Modul

### 1. Modul Deteksi Balon Lokal (`src/services/localEngine.js` & `detection.js`)
- **Model:** `koharu-yolo26s-seg.onnx` (~15 MB), arsitektur YOLOv8/YOLOv26 yang dilatih khusus deteksi manga.
- **Kelas:** Mendeteksi 4 kelas: `frame`, `dialogue_text`, `balloon`, `onomatopoeia_text`.
- **Pre-processing:** Citra disesuaikan ke rasio aspek 1:1 menggunakan metode letterbox padding (1024×1024 piksel), diubah ke format RGB terpisah (planar), dan dinormalisasi menjadi array bertipe float antara 0.0 sampai 1.0.
- **Deduplikasi BBox (Solusi Kotak Ganda):**
  YOLO manga sering mengeluarkan dua kotak bertumpuk untuk satu percakapan: kotak `balloon` (lingkaran putih) dan kotak `dialogue_text` (teks di dalamnya).
  - Algoritma `mergeNestedRegions()` memeriksa apakah titik tengah kotak teks berada di dalam kotak balon (`centerInside`).
  - Jika ya, kotak teks diserap ke dalam kotak balon (`balloon.bbox` tetap dipertahankan, posisi teks disimpan sebagai `textBbox`).
  - Setelah itu, algoritma `nms()` (Non-Maximum Suppression) menyaring sisa kotak dengan ambang batas IoU (Intersection over Union) > 0.6.

### 2. Modul Pemotongan & Terjemahan Multimodal (`src/services/gemini.js`)
- **Mengapa tidak pakai Manga-OCR lokal biasa?**
  Manga-OCR tradisional berbasis ViT-WASM berjalan sangat lambat di browser (~5-10 detik per balon), boros RAM, dan sering menghasilkan string kosong pada teks vertikal berhuruf kecil atau font tulisan tangan.
- **Pendekatan Multimodal Vision:**
  Hanya potongan balon kecil (crop) yang dikirim ke Gemini Vision. Gemini membaca teks kanji/furigana langsung dari citra (OCR) sekaligus memahami konteks visual untuk menghasilkan terjemahan Bahasa Indonesia yang luwes (natural).
- **Format Pertukaran Data:**
  Gemini dipaksa merespons dalam format JSON murni:
  ```json
  {
    "original": "おい、どこへ行くんだ？",
    "translated": "WOI, MAU PERGI KE MANA LU?"
  }
  ```
- **Ketahanan Terhadap Batas Rate Limit (429/503):**
  Jika API Google mengalami lonjakan beban atau terkena kuota gratis (429 Too Many Requests), sistem tidak crash melainkan menjalankan mekanisme retry eksponensial maksimal 3 kali: percobaan 1 menunggu 1 detik, percobaan 2 menunggu 2 detik, dan percobaan 3 menunggu 4 detik, serta membaca header `Retry-After`.

### 3. Modul Tata Letak Teks Otomatis (`src/services/typesetting.js`)
- **Konvensi Huruf:** Seluruh dialog dikonversi menjadi huruf kapital (`UPPERCASE`) sesuai standar industri komik/scanlation internasional karena huruf kapital memiliki proporsi geometris seragam yang lebih rapi diatur di dalam balon melengkung.
- **Algoritma Greedy Wrap:** Teks dipisah per kata. Kata demi kata dirangkai menjadi baris baru saat panjang baris melebihi `82%` dari lebar kotak balon.
- **Algoritma Auto-Shrink Font:**
  Ukuran font awal ditentukan dari tinggi kotak (`height * 0.22`, dibatasi maksimal 42px). Jika tinggi seluruh baris teks melebihi `82%` dari tinggi kotak, ukuran font diturunkan bertahap 1 piksel per iterasi sampai batas minimal 9px.
- **Masking Teks Asli:**
  Pada kanvas terjemahan, teks bahasa Jepang dihapus dengan menggambar masker putih solid: bentuk elips (oval) untuk balon percakapan bulat, atau bentuk persegi untuk kotak narasi.

---

# BAGIAN 2: CHEAT SHEET PRESENTASI 3 MENIT (ELEVATOR PITCH)

Gunakan kerangka ini saat diminta menjelaskan aplikasi di awal presentasi:

1. **Masalah (30 Detik):**
   > *"Menerjemahkan satu bab manga secara manual membutuhkan waktu berjam-jam untuk mendeteksi balon, mengetik ulang teks kanji, menerjemahkan, menghapus teks lama di Photoshop, dan mengatur font. Sementara translator mesin biasa menghasilkan terjemahan yang kaku dan kata per kata."*

2. **Solusi & Nilai Unik DaikanTL (60 Detik):**
   > *"DaikanTL adalah aplikasi desktop lokal berbasis Tauri v2 dan Rust. Keunggulan utamanya: deteksi posisi balon teks berjalan 100% lokal di perangkat menggunakan model ONNX tanpa internet, sehingga privasi halaman utuh terjaga. Penerjemahan dialog memanfaatkan Gemini Vision berbasis BYOK (Bring Your Own Key) untuk menghasilkan bahasa percakapan santai ala scanlator Indonesia. Dilengkapi sistem auto-typesetting yang otomatis memotong baris, menyesuaikan ukuran font, dan menghapus teks lama secara presisi."*

3. **Demonstrasi Alur Kerja (60 Detik):**
   > *"Pengguna cukup drop file manga -> klik tombol Detect -> dalam 2 detik seluruh balon terdeteksi otomatis tanpa duplikasi -> teks diterjemahkan dan langsung ter-typeset rapi di panel kanan -> pengguna bisa mengoreksi lewat bilah editor bawah -> lalu klik Export untuk menyimpan ke PNG/JPEG/WebP."*

4. **Penutup & Status Teknis (30 Detik):**
   > *"Aplikasi ini sudah diuji dengan 38 automated test di Vitest untuk memastikan logika matematika deteksi dan typesetting stabil, serta didokumentasikan dalam 40 skenario kasus uji dan laporan audit keamanan."*

---

# BAGIAN 3: 50 PERTANYAAN DOSEN PENGUJI & JAWABAN SIAP PAKAI

## Kategori 1: Arsitektur & Pilihan Teknologi

#### 1. Mengapa memilih membuat aplikasi desktop (Tauri), bukan aplikasi web murni?
> **Jawaban:** 
> Komik memiliki resolusi gambar tinggi (2K/4K). Jika menggunakan web murni, mengunggah puluhan halaman komik ke server membutuhkan bandwidth besar dan membebani server backend dengan biaya komputasi yang mahal. Dengan aplikasi desktop, beban inferensi AI dan pengolahan citra ditanggung oleh perangkat pengguna sendiri (klien), sehingga nol biaya server.

#### 2. Mengapa memilih Tauri v2, bukan Electron yang lebih populer?
> **Jawaban:** 
> Electron membawa binary utuh Chromium dan Node.js sehingga ukuran installer mencapai 80–120 MB dan konsumsi RAM mencapai ratusan megabyte. Tauri menggunakan Rust sebagai backend host dan memanfaatkan Webview bawaan sistem operasi (Edge WebView2 di Windows). Hasilnya, ukuran installer DaikanTL hanya sekitar 6 MB, waktu startup instan, dan penggunaan memorinya jauh lebih efisien.

#### 3. Apa peran bahasa Rust di aplikasi ini jika antarmukanya memakai Vue?
> **Jawaban:** 
> Rust bertindak sebagai inti sistem (native application host): mengelola siklus hidup jendela native Windows, menyediakan jembatan IPC (Inter-Process Communication) yang aman, memfasilitasi dialog buka/simpan berkas sistem operasi, serta menulis berkas biner ekspor ke disk melalui scoped file system permissions.

#### 4. Mengapa tidak memindahkan semua logika pemrosesan gambar dan AI ke Rust saja?
> **Jawaban:** 
> Ini adalah keputusan trade-off rekayasa perangkat lunak: API HTML5 Canvas dan WebAssembly di sisi Webview sudah sangat matang dan cepat untuk manipulasi visual interaktif 60 FPS. Arsitektur ini memisahkan layer presentasi reaktif (Vue) dengan layer sistem operasi (Rust). Roadmap masa depan mencakup pemindahan pemrosesan biner berat ke crate Rust (`image` dan `reqwest`).

#### 5. Mengapa menggunakan Vue 3, bukan React?
> **Jawaban:** 
> Vue 3 memiliki sistem reaktivitas yang sangat ringan (`ref`, `computed`) yang sangat cocok untuk mengikat koordinat kanvas split-view yang dinamis tanpa overhead re-rendering berlebih seperti pada Virtual DOM React.

---

## Kategori 2: AI, Deteksi Balon, dan OCR

#### 6. Apakah deteksi balon teks ini memerlukan koneksi internet?
> **Jawaban:** 
> Tidak. Deteksi balon 100% luring (offline). Model ONNX dijalankan langsung di CPU pengguna melalui runtime WebAssembly di dalam Webview.

#### 7. Model apa yang digunakan untuk mendeteksi balon teks?
> **Jawaban:** 
> Kami menggunakan model `koharu-yolo26s-seg`, varian YOLO (You Only Look Once) berbasis arsitektur deteksi objek dan segmentasi citra yang telah dilatih secara khusus pada dataset panel manga Jepang.

#### 8. Bagaimana cara kerja input citra ke model YOLO tersebut?
> **Jawaban:** 
> Gambar asli diubah ukurannya menggunakan teknik *letterboxing* ke resolusi 1024×1024 piksel dengan mempertahankan aspek rasio (area kosong diisi padding hitam). Nilai piksel RGB dinormalisasi dari rentang 0–255 menjadi tensor bertipe `Float32` dengan rentang 0.0–1.0 dalam urutan planar `[1, 3, 1024, 1024]`.

#### 9. Apa penyebab utama kotak deteksi balon bisa muncul dobel (duplikat), dan bagaimana solusinya?
> **Jawaban:** 
> Model YOLO manga mendeteksi beberapa kelas sekaligus, yaitu `balloon` (balon putih) dan `dialogue_text` (teks Jepang di dalamnya). Akibatnya, pada satu gelembung yang sama muncul dua kotak bertumpuk. Kami menyelesaikannya di `src/services/detection.js` dengan dua tahap:
> 1. **Containment Merge:** Jika titik pusat kotak teks berada di dalam kotak balon (`centerInside`), kotak teks diserap ke dalam balon.
> 2. **NMS (Non-Maximum Suppression):** Kotak-kotak sejenis yang memiliki nilai tumpang tindih (IoU) > 0.6 dieliminasi, mempertahankan kotak dengan skor keyakinan tertinggi.

#### 10. Mengapa koordinat balon disimpan dalam persentase (`%`), bukan piksel absolut?
> **Jawaban:** 
> Agar resolusi-independen. Koordinat yang sama dapat langsung digunakan untuk merender preview pada kanvas CSS yang di-zoom/pan, memotong crop citra pada kanvas sementara, dan merender hasil akhir pada resolusi gambar asli saat ekspor tanpa memerlukan konversi matriks ulang.

#### 11. Mengapa tidak menggunakan OCR lokal seperti Manga-OCR atau Tesseract?
> **Jawaban:** 
> Tesseract memiliki akurasi sangat buruk pada kanji vertikal dan teks tulisan tangan manga. Manga-OCR (ViT) sebenarnya akurat, tetapi saat dijalankan di browser via Transformers.js WebAssembly, modelnya berukuran >400 MB, membutuhkan waktu 5-8 detik per balon, dan rentan kehabisan memori. Pendekatan multimodal (Gemini Vision) memproses OCR dan translasi sekaligus dalam satu panggilan API secara instan.

#### 12. Bagaimana jika ada balon percakapan yang tidak terdeteksi oleh AI?
> **Jawaban:** 
> Kami menyediakan fitur fallback berupa **Shape Tool (`A`)**. Pengguna cukup menekan tombol A atau ikon pensil pada toolbar, lalu melakukan klik-drag langsung pada gambar untuk menandai kotak balon manual. Sistem akan langsung memotong area tersebut dan mengirimkannya ke Gemini.

---

## Kategori 3: Integrasi Large Language Model (LLM) & Gemini

#### 13. Model Gemini versi mana yang digunakan dan mengapa?
> **Jawaban:** 
> Kami mematok versi `gemini-3.1-flash-lite`. Model ini memiliki latensi respons multimodal paling rendah (<1.5 detik), biaya komputasi/kuota paling hemat, serta sangat andal dalam mengenali teks bahasa Asia Timur dari cuplikan gambar beresolusi rendah.

#### 14. Bagaimana Anda mencegah terjemahan menjadi kaku atau seperti robot?
> **Jawaban:** 
> Melalui *System Prompt Engineering* di `src/services/prompts.js`. Kami menginstruksikan model untuk bertindak sebagai scanlator profesional dengan aturan: menggunakan kata ganti santai ("aku/kamu" atau "gue/lu" sesuai konteks), menggunakan partikel percakapan alami bahasa Indonesia ("sih", "kok", "kan", "dong"), dan melarang terjemahan kata per kata (*literal translation*).

#### 15. Bagaimana sistem menangani teks efek suara (SFX / Onomatopoeia) agar tidak diterjemahkan ngawur?
> **Jawaban:** 
> Prompt dirancang dengan aturan: jika teks dalam cuplikan gambar merupakan efek suara lingkungan (onomatope seperti *DOKI-DOKI*, *DON*, *BAM*) atau tidak memiliki arti dialog yang jelas, Gemini diinstruksikan mengembalikan token khusus `"SKIP"`. Di sisi aplikasi, balon tersebut tidak akan ditimpa teks terjemahan.

#### 16. Apa yang terjadi jika API Gemini mengembalikan error 429 (Too Many Requests / Kuota Habis)?
> **Jawaban:** 
> Kami mengimplementasikan algoritma retry otomatis dengan *exponential backoff* di `src/services/gemini.js`. Sistem akan mencoba kembali maksimal 3 kali dengan jeda waktu meningkat (1 detik, 2 detik, 4 detik) dan membaca durasi jeda resmi dari response header `Retry-After`. Jika tetap gagal, sistem menampilkan notifikasi kesalahan yang jelas tanpa menyebabkan aplikasi macet.

#### 17. Mengapa pengiriman balon ke Gemini dilakukan secara serial (satu per satu), bukan langsung semua balon sekaligus?
> **Jawaban:** 
> Untuk menjaga keandalan rate-limit pada akun gratis (free tier) Google AI Studio yang membatasi RPM (Requests Per Minute), serta mempermudah pengguna melihat indikator progres pengerjaan (*"Memproses 1 dari 5..."*) secara langsung.

---

## Kategori 4: Typesetting & Manipulasi Kanvas

#### 18. Bagaimana rumus matematika teks bisa otomatis pas di dalam balon tanpa meluber keluar?
> **Jawaban:** 
> Logika auto-fit dihitung dalam loop di `src/services/typesetting.js`:
> 1. Hitung batas lebar maksimum: `maxWidth = width * 0.82`.
> 2. Hitung batas tinggi maksimum: `maxHeight = height * 0.82`.
> 3. Tentukan ukuran font awal: `height * 0.22`.
> 4. Lakukan word-wrap teks pada ukuran font tersebut.
> 5. Hitung tinggi blok: `jumlah_baris * (fontSize * 1.08)`.
> 6. Jika tinggi blok melebihi `maxHeight`, kurangi `fontSize` sebesar 1px dan ulangi hingga ukuran terkecil 9px.

#### 19. Mengapa batas kotak dibatasi 82% (`0.82`), mengapa tidak 100%?
> **Jawaban:** 
> Karena balon teks manga umumnya berbentuk elips melengkung atau oval, bukan kotak siku. Area sudut pada kotak persegi panjang adalah area kosong di luar balon. Batasan 82% memastikan teks hanya menempati area inti di tengah lingkaran balon tanpa menabrak garis tepi gambar.

#### 20. Mengapa seluruh teks terjemahan otomatis dijadikan huruf kapital (UPPERCASE)?
> **Jawaban:** 
> Ini adalah standar tipografi resmi dalam industri komik dan manga scanlation internasional (seperti komik Marvel, DC, maupun manga alih bahasa). Huruf kapital memiliki tinggi huruf (*cap-height*) yang rata tanpa *ascender* (seperti huruf b, d) atau *descender* (seperti huruf p, y), sehingga jarak antarbaris (*line-height*) dapat dirapatkan secara konsisten.

#### 21. Bagaimana cara menghilangkan teks bahasa Jepang asli dari halaman komik?
> **Jawaban:** 
> Sebelum teks terjemahan digambar, kanvas mengeksekusi perintah masking solid putih:
> - Untuk tipe `bubble`, digambar elips putih (`context.ellipse()`) sesuai bounding box lalu di-clip.
> - Untuk tipe `text`, digambar persegi panjang putih (`context.fillRect()`).
> Setelah area tertutup putih bersih, teks baru dicetak di atasnya dengan warna gelap.

#### 22. Mengapa tidak menggunakan inpainting AI untuk menghapus teks asli?
> **Jawaban:** 
> Model inpainting seperti LaMa memerlukan komputasi tensor berat yang membutuhkan waktu 5-10 detik per balon dan memperbesar ukuran aplikasi hingga ratusan megabyte. Balon manga Jepang mayoritas berlatar belakang putih polos, sehingga teknik solid white masking memberikan hasil yang instan (0 milidetik), bersih, dan bebas artefak blur. Inpainting kami masukkan ke dalam rencana rilis lanjutan untuk balon berlatar belakang gambar transparan.

#### 23. Bagaimana cara menangani teks yang orientasinya vertikal (membaca dari atas ke bawah)?
> **Jawaban:** 
> Sistem menyediakan tombol toggle orientasi vertikal. Saat aktif, teks dipisahkan satu karakter per baris (`characters.join('\n')`) dan ukuran font disesuaikan secara proporsional terhadap tinggi kotak dibagi jumlah karakter (`height / chars * 0.78`).

---

## Kategori 5: Keamanan, Privasi & Kelaikan Sistem

#### 24. Di mana API key Gemini pengguna disimpan? Apakah aman?
> **Jawaban:** 
> Aplikasi menggunakan konsep **BYOK (Bring Your Own Key)**. Kunci API tidak pernah ditanamkan di dalam installer dan tidak pernah dikirim ke server pembuat aplikasi. Kunci disimpan di `localStorage` lokal WebView pengguna. Sebagai hasil rekomendasi audit keamanan, kami merencanakan pemindahan penyimpanan ke Windows Credential Manager (DPAPI) via backend Rust.

#### 25. Temuan apa saja yang diperoleh dari audit keamanan perangkat lunak pada kode ini?
> **Jawaban:** 
> Berdasarkan review defensif:
> 1. **Parameter Query API Key (Medium):** Awalnya key dikirim via URL `?key=...`. Ini berisiko tercatat pada log proxy/AV. Solusi: dipindahkan ke header HTTP `x-goog-api-key`.
> 2. **Content Security Policy (Low):** Konfigurasi CSP pada WebView2 dinonaktifkan (`csp: null`). Solusi: mengaktifkan CSP ketat dengan whitelist hanya domain Google dan HuggingFace serta izin `wasm-unsafe-eval`.
> 3. **Integritas Model ONNX (Low-Medium):** Pengunduhan model saat runtime perlu diverifikasi menggunakan pencocokan checksum hash SHA-256 untuk mencegah serangan manipulasi model (*supply-chain*).

#### 26. Apakah aplikasi ini mengirimkan seluruh halaman komik pengguna ke server pihak ketiga?
> **Jawaban:** 
> Tidak. Halaman manga utuh tidak pernah keluar dari memori komputer pengguna. Yang dikirim ke API Gemini hanyalah potongan gambar (*crop*) dari masing-masing balon teks kecil saat pengguna menekan tombol terjemahan.

#### 27. Bisakah teks jahat di dalam komik melakukan peretasan (*Prompt Injection*)?
> **Jawaban:** 
> Risiko eksekusi kode tidak ada (XSS nihil), karena seluruh teks hasil terjemahan di-escape secara otomatis oleh template binding Vue (`{{ }}`) dan dicetak ke kanvas murni sebagai string grafik piksel tanpa melewati fungsi berbahaya seperti `v-html` atau `eval()`. Paling banter, teks komik hanya dapat mengecoh makna terjemahan bahasa itu sendiri.

#### 28. Apakah aplikasi ini memiliki celah Arbitrary File Write (menulis file sembarangan)?
> **Jawaban:** 
> Tidak. Plugin Tauri File System dikonfigurasi dengan cakupan izin ketat (`fs:default`). Akses penulisan berkas ekspor hanya dibuka secara dinamis oleh plugin dialog native Windows untuk alamat path yang secara sadar dipilih dan disetujui pengguna pada jendela Save Dialog.

---

## Kategori 6: Pengujian & Kualitas Perangkat Lunak (QA)

#### 29. Metode pengujian apa yang diterapkan dalam proyek ini?
> **Jawaban:** 
> Kami menerapkan pengujian otomatis (*automated unit testing*) menggunakan framework **Vitest** untuk menguji modul logika murni (`detection.js` dan `typesetting.js`), serta **40 skenario pengujian manual** terstruktur yang mencakup pengujian fungsional UI, penanganan error, validasi berkas, dan ketahanan jaringan.

#### 30. Berapa banyak automated test yang sudah dibuat dan apa yang diuji?
> **Jawaban:** 
> Di aplikasi desktop terdapat **38 automated test** yang seluruhnya lulus (`38 passed`):
> - **13 test pada modul deteksi:** menguji perhitungan IoU, kalkulasi titik tengah, verifikasi titik di dalam kotak, algoritma deduplikasi NMS, dan penggabungan kotak teks bersarang (*containment merge*).
> - **18 test pada modul typesetting:** menguji konversi huruf kapital, algoritma pemotongan baris (*word wrap*), penyusutan ukuran font adaptif, batasan rasio lebar-tinggi, dan formatting teks vertikal.
> - **7 test pada modul lisensi:** format key, status aktif/kedaluwarsa/dicabut, masa toleransi offline 7 hari, penyimpanan hasil verifikasi, dan pesan saat offline.
>
> Website memiliki 6 test tambahan (harga dihitung di server, format key, status lisensi dari baris database).

#### 31. Mengapa fungsi `measureTypeset` bisa diuji di Vitest (Node.js) padahal `measureText` adalah fungsi Canvas browser?
> **Jawaban:** 
> Di `src/services/typesetting.js`, kami menerapkan pola arsitektur *graceful fallback*: jika dieksekusi di browser, fungsi menggunakan konteks asli `HTML5Canvas.measureText()`. Jika dieksekusi di lingkungan Node.js (saat automated test dijalankan), fungsi secara otomatis beralih ke estimasi deterministik berbasis rasio lebar karakter (`FALLBACK_CHAR_WIDTH_RATIO = 0.64`). Hal ini membuat logika typesetting 100% testable tanpa memerlukan mock browser yang rumit.

#### 32. Bagaimana cara membuktikan bahwa akurasi deteksi dan terjemahan berjalan baik?
> **Jawaban:** 
> Melalui matriks keterlacutan pengujian di `TEST_CASES.md` (kasus uji TC-01 hingga TC-40), di mana kami menguji variasi halaman manga: halaman tanpa teks, halaman penuh dialog padat, balon berbentuk elips miring, dan tulisan vertikal.

---

## Kategori 7: Alur Multi-Halaman & Pengelolaan State

#### 33. Bagaimana cara aplikasi mengelola data ketika pengguna memuat 10 halaman komik sekaligus?
> **Jawaban:** 
> State dikelola secara reaktif pada array `pages` di `src/App.vue`. Setiap objek halaman menyimpan: URL objek gambar, nama berkas, dan array `bubbles` miliknya sendiri. Saat berpindah halaman, fungsi `syncActivePage()` menyimpan kondisi balon halaman aktif ke dalam memori sebelum memuat data halaman tujuan.

#### 34. Apakah membuka banyak halaman komik tidak membuat aplikasi kehabisan memori RAM (*Memory Leak*)?
> **Jawaban:** 
> Gambar tidak disimpan sebagai string base64 besar di dalam Vue, melainkan sebagai *DOM Object URL* (`URL.createObjectURL()`) yang merujuk pada referensi blob internal browser. Memori hanya dialokasikan secara dinamis saat halaman tersebut aktif di kanvas.

#### 35. Mengapa hasil terjemahan hilang saat jendela aplikasi ditutup?
> **Jawaban:** 
> Sesuai batasan sistem di SRS, sesi kerja bersifat *in-memory* demi menjaga privasi dan kesederhanaan arsitektur tanpa basis data lokal yang membebani disk. Pengguna diarahkan untuk segera mengekspor hasil ke berkas gambar setelah proses selesai.

---

## Kategori 8: Model Bisnis & Spesifikasi Dokumen SRS

#### 36. Dalam SRS disebutkan model Free dan Supporter, bagaimana pembagian fiturnya?
> **Jawaban:** 
> - **Free Tier:** Memiliki fungsionalitas translasi lengkap: deteksi balon lokal, terjemahan Gemini BYOK, typesetting otomatis, edit manual, dan ekspor satuan ke PNG/JPEG/WebP.
> - **Supporter Tier:** Ditujukan untuk kebutuhan scanlator profesional berkecepatan tinggi: membuka fitur *Multi-Page Batch Translation* (otomatis menerjemahkan seluruh bab sekaligus), manajemen urutan halaman (*page reordering*), dan ekspor massal ke arsip CBZ atau PDF multi-halaman.

#### 37. Mengapa tidak membatasi kuota halaman (misal: 20 halaman/hari) di aplikasi desktop?
> **Jawaban:** 
> Karena seluruh proses inferensi AI dan kuota API ditanggung oleh pengguna sendiri (BYOK dan model lokal). Membatasi kuota pada aplikasi offline tanpa server komputasi adalah pembatasan artifisial yang merugikan pengguna. Nilai tambah yang kami jual pada paket Supporter adalah **efisiensi alur kerja (workflow automation)**, bukan kuota teks.

#### 37a. Di mana database-nya, dan bagaimana aplikasi desktop terhubung ke website?
> **Jawaban:** 
> Database ada di sisi website, memakai **Cloudflare D1** (SQLite yang terhubung ke Cloudflare Worker). Isinya dua tabel: `orders` (transaksi Midtrans) dan `licenses` (kunci lisensi + masa berlaku). Skema ada di `migrations/0001_init.sql`, dan semua query ada di `worker/index.js` repo website.
>
> Aplikasi desktop **tidak pernah mengakses database langsung**. Aplikasi memanggil `POST /api/license/verify` dengan key, Worker menjalankan `SELECT ... FROM licenses WHERE key = ?`, lalu mengembalikan status (`active`, `expired`, `revoked`, `unknown`). Dengan begitu kredensial database tidak pernah ada di dalam installer.

#### 37b. Kalau database-nya di cloud, bagaimana cara menunjukkannya ke dosen?
> **Jawaban:** 
> D1 punya mode lokal. Di repo website jalankan `npx wrangler d1 migrations apply daikantl --local`, isi data contoh dengan `--file=db/seed.sql`, lalu `npx wrangler d1 execute daikantl --local --command "SELECT * FROM licenses"`. Versi produksinya bisa dilihat di Cloudflare Dashboard → D1 → Console.

#### 37c. Bagaimana mencegah orang memalsukan pembayaran untuk mendapat lisensi?
> **Jawaban:** 
> (1) Harga dihitung ulang di server, bukan dari browser. (2) `order_id` adalah UUID acak, jadi tidak bisa ditebak. (3) Setelah popup Midtrans sukses, server **menanyakan sendiri** status transaksi ke Midtrans memakai server key, lalu mencocokkan nominalnya dengan tabel `orders` sebelum menerbitkan lisensi. Callback dari browser hanya dianggap pemicu, bukan bukti bayar.
>
> Batasan yang kami akui: status Supporter di aplikasi disimpan di `localStorage`, jadi pengguna yang paham devtools bisa mengubahnya. Untuk tugas ini sepadan; untuk komersial perlu tanda tangan digital pada respons server.

#### 38. Mengapa format berkas paket proyek `.chi` / `.dktl` dihilangkan dari sistem?
> **Jawaban:** 
> Berdasarkan prinsip kesederhanaan dan portabilitas (*YAGNI - You Aren't Gonna Need It*), scanlator komik pada akhirnya hanya membutuhkan berkas citra standar (PNG/WebP) untuk diunggah ke situs baca komik. Membuat format proyek biner baru menambah kompleksitas kode dan risiko korupsi berkas tanpa memberikan nilai tambah esensial.

---

## Kategori 9: Pertanyaan Jebakan Dosen (Killer Questions)

#### 39. *"Aplikasi ini kan cuma pembungkus (wrapper) API Gemini saja, apa susahnya?"*
> **Jawaban:**
> *"Panggilan API Gemini hanyalah salah satu komponen dari pipeline lengkap kami. Nilai rekayasa perangkat lunak utama DaikanTL terletak pada:*
> 1. *Integrasi model inferensi visi lokal (ONNX WebAssembly) tanpa ketergantungan server.*
> 2. *Algoritma penggabungan geometri dan NMS untuk memecahkan masalah deteksi duplikat.*
> 3. *Engine auto-typesetting matematika yang menghitung word-wrapping dan auto-shrink font secara adaptif terhadap bentuk balon.*
> 4. *Sinkronisasi viewport dual-canvas (pan/zoom) 60 FPS pada aplikasi desktop native bertaraf enterprise."*

#### 40. *"Kalau internet mati, apakah aplikasi ini masih bisa dipakai?"*
> **Jawaban:** 
> *"Ya, sebagian besar fitur inti tetap berfungsi: pengguna tetap bisa membuka gambar, menjalankan deteksi balon otomatis dengan model ONNX lokal, menggambar kotak manual, mengetik teks terjemahan secara mandiri, dan mengekspor hasilnya. Yang membutuhkan internet hanyalah layanan penerjemahan otomatis Gemini Vision."*

#### 41. *"Apakah aplikasi ini melanggar hak cipta penerbit manga?"*
> **Jawaban:** 
> *"Secara hukum tidak. DaikanTL berkedudukan murni sebagai perangkat lunak alat bantu (utility software), analog dengan aplikasi seperti Adobe Photoshop atau OCR reader. Sistem kami tidak menyediakan, mengunduh, maupun mendistribusikan materi komik berhak cipta apa pun. Seluruh berkas yang diproses adalah berkas lokal milik pengguna dan menjadi tanggung jawab pribadi pengguna."*

#### 42. *"Mengapa font yang dipakai Arial, bukan font khusus komik seperti Wild Words?"*
> **Jawaban:** 
> *"Font Arial tersedia secara bawaan di 100% komputer Windows tanpa memerlukan instalasi tambahan, sehingga tata letak rendering kanvas dijamin identik di semua komputer penguji. Kami sudah menyediakan selektor preset font di menu Settings untuk font komik pihak ketiga jika pengguna telah menginstalnya di sistem mereka."*

#### 43. *"Berapa perkiraan biaya API yang dihabiskan untuk menerjemahkan 1 bab manga (20 halaman)?"*
> **Jawaban:** 
> *"Satu halaman rata-rata berisi 5–8 balon percakapan. Satu bab (20 halaman) membutuhkan sekitar 100–160 request cuplikan gambar kecil. Dengan model Gemini 3.1 Flash Lite, kuota gratis Google AI Studio menyediakan hingga 15 RPM (Request Per Minute) secara cuma-cuma, sehingga untuk penggunaan wajar pengguna tidak mengeluarkan biaya sama sekali (Rp 0)."*

#### 44. *"Apa yang membedakan aplikasi ini dengan ekstensi penerjemah manga di browser?"*
> **Jawaban:** 
> *"Ekstensi browser menerjemahkan gambar di halaman web secara mentah dengan menempelkan kotak teks HTML transparan yang merusak estetika dan tidak bisa diedit. DaikanTL menyediakan kanvas kerja dua panel, teks asli ditutup rapi dengan masking elips, font disesuaikan dengan proporsi balon, teks bisa diedit secara bebas, dan hasilnya bisa diekspor kembali menjadi berkas gambar komik beresolusi penuh."*

#### 45. *"Bagaimana jika teks di manga tidak memiliki balon, misalnya teks narasi di latar belakang panel?"*
> **Jawaban:** 
> *"Sistem kami menyediakan tipe bounding box `text` (persegi panjang) di samping tipe `bubble` (oval). Model kami mendeteksi kelas `dialogue_text` untuk teks bebas, dan pengguna juga dapat menandainya secara manual dengan Shape Tool."*

#### 46. *"Bagaimana Anda menjamin bahwa aplikasi ini tidak membocorkan data gambar pengguna ke publik?"*
> **Jawaban:** 
> *"Arsitektur kami adalah arsitektur tanpa server (serverless client). Tidak ada server perantara milik kami yang menampung gambar. Komunikasi data hanya terjadi langsung antara komputer pengguna ke endpoint resmi Google Cloud dengan enkripsi TLS 1.3."*

#### 47. *"Mengapa Anda tidak menggunakan teknik letter-spacing atau hyphenation pada kata yang panjang?"*
> **Jawaban:** 
> *"Bahasa Indonesia memiliki pola suku kata yang jika dipotong sembarangan dengan tanda hubung (*hyphen*) dapat mengubah makna atau merusak kenyamanan membaca komik. Pendekatan auto-shrink (mengecilkan ukuran font satu tingkat) jauh lebih efektif menjaga keutuhan kata dibandingkan memecah kata."*

#### 48. *"Apa rencana pengembangan Anda jika proyek ini dilanjutkan ke tahap komersial?"*
> **Jawaban:** 
> *"Ada tiga fokus utama: pertama, integrasi model inpainting AI ringan untuk menghapus teks pada latar belakang bergambar kompleks; kedua, pemindahan modul HTTP client ke Rust untuk enkripsi credential DPAPI; dan ketiga, pembuatan portal web pembayaran lisensi paket Supporter."*

#### 49. *"Berapa persentase progress keseluruhan aplikasi ini saat ini?"*
> **Jawaban:** 
> *"Secara fungsional fitur inti telah mencapai **sekitar 85%**: pipeline deteksi lokal, Gemini multimodal, auto-typesetting, dual-viewport, dan ekspor berkas sudah selesai dan teruji dengan 38 unit test, ditambah sistem lisensi yang tersambung ke database website. Sisa 15% adalah fitur Supporter lanjutan (ekspor CBZ/PDF, kelola urutan halaman), webhook pembayaran, dan inpainting latar belakang kompleks."*

#### 50. *"Jika harus memilih satu hal yang paling inovatif dari karya Anda, apa itu?"*
> **Jawaban:** 
> *"Penggabungan deteksi visi lokal dengan Large Multimodal Model dalam satu siklus kerja desktop yang sangat ringan (<10 MB installer). Kami berhasil memecahkan masalah privasi dan biaya komputasi server sekaligus menghadirkan kualitas terjemahan percakapan yang sangat luwes dan tertata rapi secara otomatis."*
