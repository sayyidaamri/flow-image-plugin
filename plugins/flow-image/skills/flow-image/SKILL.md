---
name: flow-image
description: Generate gambar/ilustrasi/aset dengan Nano Banana lewat Google Flow (gratis) dari folder mana pun, hasil 1K atau 2K disimpan ke folder pilihan, dan proyek Flow selalu diberi nama. Mendukung BULK (puluhan/ratusan gambar bernama dari beberapa pesan, tanpa 1 prompt per gambar). Pakai saat user minta "generate gambar", "buatkan gambar/ilustrasi/aset", "pakai nano banana / google flow / flow", "generate banyak/semua gambar sekaligus", atau minta sprite sheet, props, latar, atau variasi gambar dengan referensi gambar.
---

# flow-image — generate gambar lewat Google Flow (Nano Banana)

Mengotomasi Google Flow dengan Playwright memakai akun Google user yang sudah login. Bisa dipanggil dari folder mana pun.

**Mode browser: headless dulu** (`gen` dan `bulk`). Setiap kegagalan didiagnosis otomatis (lihat "Diagnosis error"). Setelah 2 kegagalan headless (`bulk`: per permintaan; `gen`: per job), skrip **beralih sendiri ke jendela Chrome terlihat** dan mengulang, kecuali diagnosis menunjuk sebab yang tidak bergantung pada mode browser (kuota, login, prompt ditolak, batas 24 aset). Log mencetak `mode browser: ...` dan `BERALIH ke jendela Chrome terlihat` bila itu terjadi; beri tahu user saat jendela muncul dan jangan diklik. `--headed` = langsung terlihat, `--no-fallback` = tetap headless.

**Model & kuota: turun model otomatis** (`gen` dan `bulk`). Flow punya 3 model gambar (Setelan agen > Default gambar, dicek Des 2026): **Nano Banana 3** (default, terbaik) > **Nano Banana 2.1** > **Nano Banana 2 Lite** (kuota paling longgar). Skrip mulai dari Nano Banana 3; bila diagnosis menunjukkan `KUOTA` (429/RESOURCE_EXHAUSTED atau "kuota harian"), skrip **langsung beralih ke model berikutnya** dan mengulang permintaan yang sama tanpa menunggu. Log mencetak `model: ...` di awal dan `BERALIH MODEL ke ...` saat turun. `--model "Nano Banana 2.1"` = mulai dari model tertentu (mis. kuota model atas sudah habis hari ini), `--no-model-fallback` = jangan ganti model (gambar yang harus konsisten dengan satu model). Daftar model ada di `MODELS` di `scripts/diag.mjs`; bila Flow menambah/mengganti model, perbarui di sana. Beri tahu user model apa yang dipakai bila terjadi peralihan.

Skrip: `<SKILL_DIR>/scripts/flow.mjs` (jalankan dengan `node`). `<SKILL_DIR>` = folder tempat SKILL.md ini berada (ditampilkan sebagai "Base directory for this skill" saat skill dimuat). Di perintah, selalu ganti `<SKILL_DIR>` dengan path absolut lengkap, dalam tanda kutip.
Data (profil login Google + daftar proyek): `%LOCALAPPDATA%\flow-image` (macOS/Linux: `~/AppData/Local/flow-image`; bisa diganti env `FLOW_IMAGE_HOME`). Isinya sesi akun user: jangan dibuka, dicetak, disalin, atau di-commit.

## Setup pertama kali (cek setiap kali skill dipakai)

1. Bila `<SKILL_DIR>/node_modules/playwright` belum ada, jalankan `npm install --omit=dev` di `<SKILL_DIR>`. Browser Playwright tidak perlu diunduh: skrip memakai Google Chrome yang terpasang (`channel: 'chrome'`). Bila Chrome tidak ada, minta user memasang Google Chrome.
2. Bila perintah mengembalikan `NEED_LOGIN` (termasuk pada pemakaian pertama), minta user mengetik `! node "<SKILL_DIR>/scripts/flow.mjs" login`, login ke akun Google di jendela Chrome yang terbuka, lalu menutup jendela itu.
3. Selector skrip berbasis teks UI Google Flow **bahasa Indonesia** ("Project baru", "Upload media", "Resolusi ditingkatkan"). Bila skrip gagal menemukan elemen dan UI Flow user berbahasa lain, sarankan user mengganti bahasa akun Google ke Bahasa Indonesia.

## Perintah

```
# satu gambar
node "<SKILL_DIR>/scripts/flow.mjs" gen --project "Nama Proyek" --out <folder-hasil> --name <nama_file> --ratio 16:9 --prompt "..." [--ref gambar.jpg] [--res 2k|1k]

# banyak gambar: file JSON [{name, prompt, ratio, refs:[...]}] atau PROMPT_ASSET.md (daftar prompt bernomor)
node "<SKILL_DIR>/scripts/flow.mjs" gen --project "Nama Proyek" --out <folder-hasil> --jobs jobs.json [--only B01,B02]

# BULK: banyak gambar bernama sekaligus (lihat bagian "Bulk" di bawah)
node "<SKILL_DIR>/scripts/flow.mjs" bulk --project "Nama Proyek" --out <folder-hasil> --jobs bulk.json [--res 1k|2k] [--ratio 4:3] [--chunk 12] [--only grupA,grupB] [--download-only]

node "<SKILL_DIR>/scripts/flow.mjs" projects     # daftar proyek Flow yang tercatat
node "<SKILL_DIR>/scripts/flow.mjs" login        # hanya jika sesi habis (membuka Chrome sekali)
```
Contoh file job: `<SKILL_DIR>/examples/jobs.json` (untuk `gen`) dan `<SKILL_DIR>/examples/bulk.json` (untuk `bulk`).

Opsi tambahan: `--model "Nano Banana 3|Nano Banana 2.1|Nano Banana 2 Lite"` (model awal), `--no-model-fallback` (jangan turun model saat kuota habis), `--headed` (langsung jendela terlihat), `--no-fallback` (jangan beralih ke terlihat), `--project-url <url>` (pakai proyek Flow yang sudah ada).

## Diagnosis error (jangan menebak)

Setiap percobaan gagal menulis `<out>/_diag_<label>.json` + `.png` (`diag.mjs`) dan mencetak:
```
  DIAG gen_1_headless_1 [headless]: DITOLAK: ... | HEADLESS: user agent berisi "HeadlessChrome" | ...
    403 POST aisandbox-pa.googleapis.com/... | { "error": ... }
    UI: ...teks di sekitar pesan error di panel Flow...
```
Isinya: request yang gagal (status, method, endpoint, potongan isi respons error), error console/halaman, teks UI di sekitar pesan error, user agent, `navigator.webdriver`, dan label penyebab: `LIMIT`, `KUOTA` (429), `LOGIN` (401), `PROMPT` (filter kebijakan), `DITOLAK` (403/reCAPTCHA), `SERVER` (5xx), `HEADLESS`. Tidak ada cookie/header yang direkam; email disamarkan. **Baca baris DIAG sebelum menyimpulkan penyebab**, lalu laporkan ke user apa adanya. Hapus file `_diag_*` dari folder hasil setelah selesai (jangan ikut terpublikasi).

## Bulk: banyak gambar dari beberapa pesan (bukan 1 prompt per gambar)

Flow punya agen obrolan. Satu pesan seperti "Buat 12 gambar terpisah (12 output berbeda, bukan kolase)..." menghasilkan 12 gambar sekaligus, jadi `bulk` jauh lebih cepat daripada `gen` yang 1 prompt = 1 gambar (±70–120 dtk per gambar). Perintah `bulk` mengirim pesan, menunggu, lalu mengunduh semuanya.

`bulk.json`, dua bentuk:
```json
[{ "group": "folkbyra", "style": "gaya bersama, bahasa Inggris", "items": ["deskripsi spesifik gambar 1", "gambar 2", "..."] }]
[{ "name": "hero-kopi", "prompt": "..." }]
```
Bentuk pertama menamai file `folkbyra-1.jpg`, `folkbyra-2.jpg`, dst. Taruh gaya yang sama di `style`, dan tulis tiap item **spesifik** (subjek, komposisi, lensa, cahaya, palet), karena instruksi spesifik per gambar yang menentukan kualitas.

Hal yang sudah diuji dan perlu diketahui:
- **Batas 24 aset per permintaan.** Meminta lebih akan dijawab Flow "Batas maksimum pembuatan gambar dalam satu permintaan adalah 24 aset" dan tidak ada gambar yang dibuat. Skrip memecah otomatis per `--chunk` (default 12, maks 24). Terukur: ±1,3–1,5 menit per permintaan, jadi 102 gambar (±9 permintaan @12) kira-kira 12–13 menit generate, lalu unduh (1k ±3–4 dtk/gambar, 2k ±18 dtk/gambar). Error sementara terjadi pada ukuran 12 maupun 24, jadi ukuran potongan tidak menghilangkannya; pengulangan otomatis yang menanganinya.
- **Penamaan bekerja, lewat kode `[nama]` di prompt.** Sejak UI Flow November 2026, judul aset dibuat otomatis oleh Flow (mis. "Two couples laughing at breakfast") dan **tidak lagi** sama dengan nama yang diminta. Nama asli tersimpan sebagai `[nama]` di awal teks prompt pada panel kanan tampilan detail. Skrip membuka gambar teratas, menelusuri dengan panah kanan, membaca kode itu (judul hanya cadangan untuk UI lama), dan menyimpan file sesuai nama. Posisi telusur ditandai lewat URL `/edit/<id>`, bukan judul, karena judul bisa kembar.
- **Error sementara** "Terjadi error. Coba lagi." kadang muncul di tengah. Skrip mendeteksinya dan mengulang permintaan sampai 3 kali.
- **Bisa dilanjutkan.** File yang sudah ada di `--out` dilewati, jadi jalankan ulang perintah yang sama setelah terputus. Bila gambar sudah terbuat di Flow tetapi belum terunduh, pakai `--download-only` agar tidak membuat duplikat.
- **Hanya 1 sesi Flow sekaligus** (profil Chrome terkunci). Jangan jalankan dua perintah Flow berbarengan.
- Hasil bulk tidak mendukung `--ref`; untuk gambar dengan referensi (karakter/gaya) pakai `gen`.

## Aturan wajib

1. **Selalu beri `--project "Nama"`** yang deskriptif (mis. "Video Brand Guidelines — aset"). Nama yang sama = proyek Flow yang sama dipakai ulang (tercatat otomatis); nama baru = proyek baru dibuat dan diberi nama. Jangan biarkan proyek bernama tanggal.
2. **Selalu beri `--out`** ke folder yang masuk akal di proyek user (mis. `<proyek>/assets`). Hasil: `<out>/<name>.jpg`; baris `OUT: <path>` di akhir log menunjukkan file jadi.
3. Jalankan di **latar belakang** (`run_in_background`) bila lebih dari satu gambar: tiap gambar ±70–120 dtk. Satu gambar boleh di foreground dengan timeout ≥ 600000 ms (bisa ada peralihan headless → terlihat).
4. Setelah jadi, **lihat gambarnya** (Read) sebelum melapor sukses. Periksa jumlah item, objek terpotong tepi, teks ngawur, dan warna (monokrom bisa sedikit krem). Laporkan kekurangan apa adanya; ulang kalau perlu.
5. Jangan mengubah/menghapus proyek Flow lain milik user. Alat ini hanya membuat proyek baru atau memakai yang tercatat/diberi `--project-url`. Bila user menunjuk proyek Flow miliknya sebagai referensi, **baca/unduh saja** (buka, telusuri, unduh aset), jangan mengirim pesan atau menghapus apa pun di dalamnya; pakai asetnya sebagai `--ref` di proyek lain.
6. **Lebih dari ±5 gambar → pakai `bulk`**, bukan `gen` berulang. `gen` hanya untuk satu-dua gambar atau yang butuh `--ref`.

## Menulis prompt yang berhasil

- Tulis prompt gambar dalam **bahasa Inggris**, spesifik: gaya, isi, tata letak, latar.
- Rasio tersedia: `1:1`, `3:4`, `4:3`, `9:16`, `16:9`. Sprite sheet = 16:9; latar vertikal = 9:16; objek tunggal = 1:1.
- Model sering menulis huruf ngawur: minta **"no text, no letters, no numbers"** bila tidak butuh tulisan, dan tambahkan teks sendiri belakangan.
- Gaya konsisten: ulangi blok gaya yang sama di tiap prompt (mis. "hand-drawn editorial illustration, black ink lines, soft grayscale shading, strictly monochrome, pure white background") dan lampirkan satu gambar gaya lewat `--ref`.
- Karakter yang sama: lampirkan lembar karakter lewat `--ref` dan tulis "use the attached character sheet as the exact reference, never redesign".
- **Sheet banyak figur/objek (8+) sering meleset**: jumlah kurang, ukuran tidak seragam, baris bawah terpotong. Lebih aman 4–6 item per gambar, dan tulis "nothing cropped by the image edge, at least 80 px of white space between items".
- **Resolusi: pilih `--res 1k` atau `2k`.** Waktu generate sama; bedanya di tahap unduh. Terukur pada rasio 4:3: `1k` ("Ukuran asli") ±3–4 dtk per gambar, hasil 1200×896; `2k` ("Resolusi ditingkatkan") ±18 dtk per gambar, hasil 2400×1792. Untuk 16:9, 2K ≈ 2752×1536. `gen` default 2k, `bulk` default 1k. Pakai 1k untuk draf, foto isi galeri, atau puluhan gambar; pakai 2k untuk aset hero/cover atau yang akan diperbesar. 4K butuh upgrade berbayar (tidak didukung).
- **Sprite/animasi jalan**: minta sprite sheet 16:9 berisi 6–8 frame (3×2 atau 4×2) dengan lorong putih lebar, "same character scale, feet on the same ground line", lampirkan karakter lewat `--ref`. Potong dengan mendeteksi lorong putih, ratakan frame ke titik tumpu yang sama (mis. ujung tangan di kanan dan telapak kaki di bawah), lalu animasikan dengan CSS `steps()`. Hasil Flow cenderung abu-abu halus; untuk gaya halftone, konversi sendiri setelah diunduh.
- **Gambar tersusun berlapis** (mis. kepala + rambut yang bisa dicopot): generate tiap lapis terpisah dengan acuan yang sama, atau potong satu gambar utuh secara programatik supaya wajah tidak berubah. Acuan identitas wajah sering tidak terbawa bila hanya menyebut "same face"; gambar acuan yang gayanya sudah sama lebih ampuh.

## Pemecahan masalah

- `NEED_LOGIN`: sesi Google habis → minta user menjalankan `node "<SKILL_DIR>/scripts/flow.mjs" login` (jendela Chrome terbuka, login, tutup jendela).
- Gagal membuka Chrome: profil sedang dipakai proses lain; tutup jendela Chrome flow-image yang tersisa.
- `GAGAL ... timeout` atau elemen tak ditemukan: UI Flow mungkin berubah. Jalankan ulang dengan `--headed`, lihat baris `DIAG` dan `_diag_<nama>_*.json/.png` di folder `--out`, lalu perbaiki selector di `scripts/flow.mjs` (selector berbasis teks UI bahasa Indonesia, mis. "Project baru", "Upload media", "Resolusi ditingkatkan").
- Mengunggah referensi yang sama berulang membuat salinan ganda di proyek Flow (tidak berbahaya).
- `bulk` melaporkan "Batas maksimum ... 24 aset": turunkan `--chunk` (maks 24). Skrip memotong otomatis, jadi ini hanya muncul bila `--chunk` diset >24.
- `bulk` "permintaan GAGAL setelah 3 percobaan": baca baris `DIAG` (dan `_diag_gen_<n>_<mode>_<percobaan>.json` di `--out`) untuk penyebabnya. Label `KUOTA`: skrip sudah turun model sendiri; bila tetap gagal di model terakhir (Nano Banana 2 Lite), semua kuota habis: tunggu (kuota harian) atau pakai sumber cadangan, lalu jalankan ulang perintah yang sama (file yang sudah ada dilewati). Label `SERVER`: tunggu beberapa menit lalu ulang.
- `bulk` menggenerate tapi tidak mengunduh (ada "belum ada: ..." di akhir log): jalankan ulang dengan `--download-only`. **Jangan** jalankan ulang tanpa opsi itu, karena gambar yang sama akan dibuat lagi.
- **"permintaan N selesai" tetapi "unduh selesai: 0 baru"** atau muncul `PERINGATAN NAMA_TIDAK_TERBACA`: gambar sudah ada di Flow, yang gagal adalah pengenalan nama karena UI berubah. Langkahnya: (1) hentikan antrean, jangan generate ulang; (2) buka satu aset dengan `--headed` atau skrip baca-saja dan lihat di mana kode `[nama]` muncul (judul, prompt panel kanan, atau tempat lain); (3) sesuaikan `assetName()` di `scripts/bulk.mjs`; (4) ulang dengan `--download-only`. Ini pernah terjadi (Nov 2026, 70 gambar) saat nama pindah dari judul ke prompt; sudah diperbaiki.
- **Antrean beberapa file bulk**: jalankan file pertama dulu dan pastikan ada baris `OK ...` sebelum meneruskan sisanya, supaya masalah unduh ketahuan sejak awal.
- Satu `gen` tunggal sesekali timeout (±5 menit) padahal Flow normal: ulang saja job yang gagal (`--only <nama>`).
- **Cara `gen` mengenali hasil (diperbaiki 2026-11-27):** dulu skrip menunggu tile kiri-atas galeri berubah lalu mengunduh tile itu. Urutan galeri (masonry, rasio campur) tidak bisa dipercaya, jadi sering **mengunduh gambar lama** atau timeout padahal gambar sudah jadi. Sekarang skrip menunggu gambar **baru di balasan agen (panel kanan)**, membukanya, lalu mengunduh. Error "Terjadi error. Coba lagi." diklik ulang otomatis maks 2x.
- **Tampilan edit:** Flow kadang membuka ulang halaman edit gambar terakhir; prompt lalu masuk ke kotak "Apa yang ingin Anda ubah?" dan **mengedit gambar lama**, bukan membuat baru. `ensureGallery()` keluar dari tampilan edit sebelum mengetik. Bila muncul lagi, cek `_diag_<nama>_*.png`.
- Tetap **Read setiap hasil** sebelum dipakai; bila salah, gambar yang benar biasanya sudah ada di proyek Flow dan bisa diunduh manual oleh user.
- Catatan skrip shell: jangan menaruh JSON/skrip panjang berisi tanda kutip di heredoc `bash -c`; tulis ke file dengan alat Write lalu jalankan.
