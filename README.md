# flow-image

Skill Claude Code untuk generate gambar, ilustrasi, dan aset dengan **Nano Banana lewat Google Flow** (gratis, pakai akun Google sendiri). Bisa satu gambar, bisa bulk puluhan sampai ratusan gambar bernama sekaligus. Hasil 1K atau 2K disimpan langsung ke folder proyek.

Cara kerjanya: Claude menjalankan skrip Node + Playwright yang mengendalikan Google Chrome di komputer kamu, login dengan akun Google kamu, mengirim prompt ke Google Flow, lalu mengunduh hasilnya.

> **Hanya untuk Claude Code** (CLI, tab Code di aplikasi desktop, ekstensi VS Code/JetBrains). Skill ini **tidak berfungsi di Claude.ai**, karena butuh Chrome lokal, sesi login Google, dan akses ke folder lokal.

## Syarat

- [Claude Code](https://code.claude.com)
- Node.js 18 atau lebih baru (dengan npm)
- Google Chrome terpasang (skrip memakai Chrome yang ada, tidak mengunduh browser Playwright)
- Akun Google yang punya akses ke [Google Flow](https://flow.google.com/)
- UI Google Flow dalam **Bahasa Indonesia** (selector skrip berbasis teks UI bahasa Indonesia)

## Instalasi

### Opsi A: sebagai plugin (disarankan)

Di Claude Code:

```
/plugin marketplace add <username-github>/<nama-repo>
/plugin install flow-image@flow-image
```

### Opsi B: salin manual sebagai skill pribadi

```bash
git clone https://github.com/<username-github>/<nama-repo>.git
cp -r <nama-repo>/plugins/flow-image/skills/flow-image ~/.claude/skills/
```

Untuk satu proyek saja, salin ke `<proyek>/.claude/skills/flow-image/`.

### Setup pertama kali

Claude menjalankan `npm install` sendiri saat skill pertama kali dipakai. Kamu hanya perlu login Google sekali. Saat Claude memintanya, ketik di prompt Claude Code:

```
! node "<folder-skill>/scripts/flow.mjs" login
```

Jendela Chrome terbuka. Login ke akun Google, buka Google Flow sampai halaman utama tampil, lalu tutup jendelanya. Sesi tersimpan di `%LOCALAPPDATA%\flow-image` (macOS/Linux: `~/AppData/Local/flow-image`, atau atur lewat env `FLOW_IMAGE_HOME`). **Jangan pernah commit atau bagikan folder itu**, karena isinya sesi login akun kamu.

## Cara pakai

Panggil langsung:

```
/flow-image buatkan hero image kedai kopi 16:9, 2K, simpan ke assets/
```

Atau pakai kalimat biasa. Claude akan memuat skill ini sendiri:

```
generate 24 foto galeri kafe pakai nano banana, simpan ke public/img
```

Claude memilih sendiri:

- `gen` untuk 1–2 gambar atau gambar dengan referensi (`--ref`, misalnya lembar karakter).
- `bulk` untuk banyak gambar sekaligus (Flow membuat hingga 24 gambar per permintaan; skrip memecah otomatis).

Contoh format file job ada di [`examples/`](plugins/flow-image/skills/flow-image/examples):

- `jobs.json` untuk `gen`: `[{ name, prompt, ratio, refs }]`
- `bulk.json` untuk `bulk`: `[{ group, style, items: [...] }]` menghasilkan `galeri-1.jpg`, `galeri-2.jpg`, dst.

Menjalankan skrip langsung tanpa Claude juga bisa:

```bash
node scripts/flow.mjs gen  --project "Kedai Kopi" --out ./assets --name hero --ratio 16:9 --prompt "..."
node scripts/flow.mjs bulk --project "Kedai Kopi" --out ./assets --jobs examples/bulk.json --res 1k
node scripts/flow.mjs projects
```

## Fitur

- **Headless dulu, lalu jendela terlihat** bila gagal 2 kali (kecuali penyebabnya kuota, login, atau prompt ditolak).
- **Turun model otomatis** saat kuota habis: Nano Banana 3 → Nano Banana 2.1 → Nano Banana 2 Lite.
- **Diagnosis error**: setiap kegagalan menulis `_diag_*.json` dan `.png` di folder hasil, dengan label penyebab (`KUOTA`, `LOGIN`, `PROMPT`, `DITOLAK`, `SERVER`, `HEADLESS`, `LIMIT`).
- **Bisa dilanjutkan**: file yang sudah ada dilewati; `--download-only` mengunduh gambar yang sudah dibuat di Flow tanpa generate ulang.
- **Proyek Flow selalu diberi nama** (`--project`), dan nama yang sama memakai proyek yang sama.

## Catatan

- Google Flow bisa mengubah UI kapan saja. Bila skrip tiba-tiba gagal menemukan elemen, jalankan dengan `--headed`, cek file `_diag_*`, lalu sesuaikan selector di `scripts/flow.mjs` atau `scripts/bulk.mjs`.
- Hanya satu sesi Flow yang bisa berjalan sekaligus (profil Chrome terkunci).
- Proyek ini tidak berafiliasi dengan Google. Patuhi ketentuan layanan Google Flow saat memakainya.

## Lisensi

[MIT](LICENSE)
