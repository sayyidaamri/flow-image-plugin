#!/usr/bin/env node
// flow-image BULK: banyak gambar sekaligus lewat agen obrolan Google Flow (1 pesan = N gambar bernama), lalu unduh otomatis.
//
//   node flow.mjs bulk --project "Nama Proyek" --out <folder> --jobs bulk.json [--res 1k|2k] [--ratio 4:3] [--chunk 12] [--only a,b] [--download-only]
//   (atau langsung: node bulk.mjs --project ... )
//
// bulk.json - dua bentuk:
//   [{ "group": "folkbyra", "style": "gaya bersama (bahasa Inggris)", "items": ["deskripsi gambar 1", "deskripsi 2", ...] }, ...]
//        -> nama file: folkbyra-1.jpg, folkbyra-2.jpg, ...
//   [{ "name": "hero-kopi", "prompt": "..." }, ...]
//
// Fakta yang sudah diuji (lihat SKILL.md): Flow membatasi 24 aset per permintaan -> skrip memecah per --chunk (default 12);
// nama aset dikenali dari DUA tempat di tampilan detail: kode [nama] di teks prompt panel kanan (UI Flow sejak Nov 2026,
// judul dibuat otomatis oleh Flow, mis. "Two couples laughing at breakfast") atau judul aset (UI lama);
// "Terjadi error. Coba lagi." kadang muncul -> permintaan diulang otomatis (3x). Bisa dilanjutkan: file yang sudah ada dilewati.
// Mode browser: headless dulu (default). Tiap percobaan gagal ditulis ke _diag_*.json (request gagal, pesan UI, user agent)
// dan ringkasannya dicetak. Setelah 2 kegagalan headless, skrip beralih ke jendela Chrome terlihat, kecuali diagnosis menunjuk
// kuota / login / prompt ditolak (beralih tidak akan menolong). --headed = langsung terlihat, --no-fallback = tetap headless.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { attachDiag, fallbackUseful, MODELS, modelStart, isQuota } from './diag.mjs';
import os from 'node:os';

const args = process.argv.slice(2); if (args[0] === 'bulk') args.shift();
const opt = {};
for (let i = 0; i < args.length; i++) { const a = args[i]; if (!a.startsWith('--')) continue; const k = a.slice(2), nx = args[i + 1]; if (nx === undefined || nx.startsWith('--')) opt[k] = true; else { i++; opt[k] = nx; } }
const die = (m) => { console.error('ERROR: ' + m); process.exit(1); };
if (!opt.jobs) die('beri --jobs bulk.json'); if (!opt.project && !opt['project-url']) die('wajib beri --project "Nama Proyek"');
const DATA = process.env.FLOW_IMAGE_HOME || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'flow-image');
const PROFILE = path.join(DATA, 'profile'), REG = path.join(DATA, 'projects.json'); fs.mkdirSync(DATA, { recursive: true });
const loadReg = () => { try { return JSON.parse(fs.readFileSync(REG, 'utf8')); } catch { return {}; } };
const saveReg = (r) => fs.writeFileSync(REG, JSON.stringify(r, null, 2));
const outDir = path.resolve(opt.out || 'flow_out'); fs.mkdirSync(outDir, { recursive: true });
const res = String(opt.res || '1k').toLowerCase();                      // 1k = "Ukuran asli" (cepat), 2k = "Resolusi ditingkatkan" (lebih lama)
const ratio = opt.ratio || '4:3';
const CHUNK = Math.min(24, Math.max(1, parseInt(opt.chunk || '12', 10)));  // batas Flow: 24 aset per permintaan
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'gambar';

// ---- baca pekerjaan -> daftar item {name, text, group, style}
const raw = JSON.parse(fs.readFileSync(path.resolve(opt.jobs), 'utf8'));
let items = [];
for (const g of raw) {
  if (Array.isArray(g.items)) g.items.forEach((t, i) => items.push({ name: `${slug(g.group)}-${i + 1}`, text: t, group: slug(g.group), style: g.style || '' }));
  else items.push({ name: slug(g.name || g.prompt), text: g.prompt, group: slug(g.name || g.prompt), style: g.style || '' });
}
if (opt.only) { const set = String(opt.only).split(','); items = items.filter((x) => set.includes(x.name) || set.includes(x.group)); }
if (!items.length) die('tidak ada item');
const names = items.map((x) => x.name);
if (new Set(names).size !== names.length) die('nama file ganda di bulk.json');
const missing = () => items.filter((x) => !fs.existsSync(path.join(outDir, x.name + '.jpg')));

// ---- browser
let ctx, page, dump, mode = opt.headed ? 'headed' : 'headless';
const canFallback = mode === 'headless' && !opt['no-fallback'];
let mi = modelStart(opt.model); const modelFallback = !opt['no-model-fallback'];   // kuota habis -> model berikutnya di MODELS
const HEADLESS_TRIES = 2;                                              // kegagalan headless sebelum beralih ke jendela terlihat
async function launchCtx() {
  try { ctx = await chromium.launchPersistentContext(PROFILE, { channel: 'chrome', headless: mode === 'headless', viewport: { width: 1400, height: 900 }, acceptDownloads: true, ignoreDefaultArgs: ['--enable-automation'], args: ['--disable-blink-features=AutomationControlled'] }); }
  catch (e) { die('gagal membuka Chrome (profil dipakai proses lain? hanya 1 sesi Flow sekaligus). ' + e.message.split('\n')[0]); }
  page = ctx.pages()[0] ?? (await ctx.newPage()); dump = attachDiag(page, outDir, mode);
}
async function switchToHeaded(reason) {
  console.log(`\nBERALIH ke jendela Chrome terlihat (${reason}). Jangan klik jendelanya selama berjalan.`);
  await ctx.close().catch(() => {}); mode = 'headed'; await launchCtx(); await reopen();
}
await launchCtx();
console.log(`model: ${MODELS[mi]}${modelFallback && mi < MODELS.length - 1 ? ` (turun ke ${MODELS.slice(mi + 1).join(' > ')} bila kuota habis)` : ''}`);
console.log(`mode browser: ${mode}${canFallback ? ` (beralih ke terlihat setelah ${HEADLESS_TRIES} kegagalan bila diagnosis mendukung)` : ''}`);
const sleep = (ms) => page.waitForTimeout(ms);
const t0 = Date.now(); const el = () => ((Date.now() - t0) / 60000).toFixed(1) + ' mnt';
const tilesSel = () => [...document.querySelectorAll('img')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.x < 1030 && r.x > 230 && r.width > 150 && r.y > 60; })
  .sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y || a.getBoundingClientRect().x - b.getBoundingClientRect().x);
const tileSrcs = () => page.evaluate(`(${tilesSel.toString()})().map(e => e.src)`);
const busy = () => page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.children.length === 0 && /^\d{1,3}%$/.test((e.textContent || '').trim()) && e.offsetParent && e.getBoundingClientRect().x < 1030));
const errCount = () => page.evaluate(() => (document.body.innerText.match(/Terjadi error|Batas maksimum pembuatan|kuota harian/g) || []).length);
const title = () => page.evaluate(() => { const m = document.body.innerText.match(/arrow_back\s*\n([^\n]+)/); return m ? m[1].trim() : ''; });
// Nama aset yang sedang dibuka: kode [nama] di prompt panel kanan, atau judul bila judulnya memang salah satu nama. '' = tidak dikenali.
async function assetName() {
  const read = () => page.evaluate(() => [...document.body.innerText.matchAll(/\[([a-z0-9]+(?:-[a-z0-9]+)*)\]/g)].map((m) => m[1]));
  for (let i = 0; i < 2; i++) {
    const codes = await read(); if (codes.length) return codes.filter((c) => names.includes(c)).pop() || codes[codes.length - 1];
    const t = await title(); if (names.includes(t)) return t;
    if (!i) await sleep(1200);                                       // panel prompt kadang terlambat muncul
  }
  return '';
}
// Penanda posisi saat menelusuri: URL aset (/edit/<id>) unik, judul bisa kembar antar aset
const position = async () => page.url().includes('/edit/') ? page.url() : await title();
const needLogin = async () => page.url().includes('accounts.google.com');

async function rename(name) {
  await page.mouse.click(120, 37); await sleep(800);
  const inp = page.locator('input:visible').first(); await inp.fill(name); await page.keyboard.press('Enter'); await sleep(1500);
  const t = (await page.title()).replace(/^Google Flow\s*-\s*/, '').trim();
  if (t !== name) { await page.locator('button').filter({ hasText: /^check$/ }).first().click().catch(() => {}); await sleep(1500); }
}
async function openProject() {
  const reg = loadReg(); const name = opt.project || null; let url = opt['project-url'] || (name && reg[name]?.url);
  if (url) {
    await page.goto(url, { waitUntil: 'domcontentloaded' }); await sleep(6500);
    if (await needLogin()) die('NEED_LOGIN: jalankan node flow.mjs login');
    if (page.url().includes('/project/') && (await page.getByRole('textbox').count()) > 0) return page.url();
    console.log('proyek lama tidak bisa dibuka, membuat baru');
  }
  if (!name) die('proyek tidak bisa dibuka dan tidak ada --project');
  await page.goto('https://flow.google.com/', { waitUntil: 'domcontentloaded' }); await sleep(5000);
  if (await needLogin()) die('NEED_LOGIN: jalankan node flow.mjs login');
  await page.getByText('Project baru').first().click(); await page.waitForURL(/\/project\//, { timeout: 30000 }); await sleep(5000);
  await rename(name); const u = page.url(); reg[name] = { url: u, updated: new Date().toISOString() }; saveReg(reg); return u;
}
let projectUrl;
async function killCookieBar() {
  try { const b = page.locator('#glue-cookie-notification-bar-1 button, .glue-cookie-notification-bar button').first(); if (await b.isVisible({ timeout: 800 })) { await b.click({ timeout: 3000 }); await sleep(500); } } catch {}
  await page.evaluate(() => document.querySelectorAll('.glue-cookie-notification-bar').forEach((e) => e.remove())).catch(() => {});
}
const reopen = async () => { await page.goto(projectUrl, { waitUntil: 'domcontentloaded' }); await sleep(6500); await killCookieBar(); };

// ---- GENERATE: per potongan (<=24), 1 pesan = N gambar bernama; ulang bila Flow error
async function generate() {
  const need = missing(); if (!need.length) return;
  const chunks = []; let cur = [], curN = 0, curGroups = new Set();
  const byGroup = new Map(); for (const x of need) { if (!byGroup.has(x.group)) byGroup.set(x.group, []); byGroup.get(x.group).push(x); }
  for (const [, list] of byGroup) {                                    // jaga 1 grup tetap dalam 1 pesan bila muat
    if (curN && curN + list.length > CHUNK) { chunks.push(cur); cur = []; curN = 0; }
    for (const x of list) { if (curN >= CHUNK) { chunks.push(cur); cur = []; curN = 0; } cur.push(x); curN++; }
  }
  if (cur.length) chunks.push(cur);
  console.log(`generate ${need.length} gambar dalam ${chunks.length} permintaan (maks ${CHUNK}/permintaan)`);
  for (const [ci, ch] of chunks.entries()) {
    const groups = new Map(); for (const x of ch) { if (!groups.has(x.group)) groups.set(x.group, { style: x.style, list: [] }); groups.get(x.group).list.push(x); }
    const msg = () => `Buat ${ch.length} gambar terpisah (${ch.length} output berbeda, bukan kolase), rasio ${ratio}, model ${MODELS[mi]}. Beri NAMA setiap gambar persis sesuai kode di dalam kurung siku (nama aset di Flow, bukan teks di dalam gambar). Ikuti tiap instruksi secara spesifik. Tanpa teks, huruf, angka, atau logo di dalam gambar. ` +
      [...groups.entries()].map(([g, v]) => `KELOMPOK ${g}${v.style ? ' - gaya bersama: ' + v.style : ''} ` + v.list.map((x) => `[${x.name}] ${x.text}.`).join(' ')).join(' ');
    console.log(`\n[${el()}] permintaan ${ci + 1}/${chunks.length}: ${ch.length} gambar (pesan ${msg().length} karakter, ${MODELS[mi]})`);
    let ok = false, headlessFails = 0;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      await reopen(); const before = new Set(await tileSrcs()); const e0 = await errCount();
      await page.getByRole('textbox').last().click(); await page.keyboard.insertText(msg()); await sleep(800); await page.keyboard.press('Enter');
      let quiet = 0, sawNew = false, flowErr = false;
      for (let i = 0; i < 110; i++) {                                // maks ±15 menit per percobaan
        await sleep(8000); const bz = await busy(); if ((await tileSrcs()).some((s) => !before.has(s))) sawNew = true;
        flowErr = (await errCount()) > e0;
        if (i % 10 === 0) console.log(`  [${el()}] percobaan ${attempt} busy=${bz} gambarBaru=${sawNew} errorFlow=${flowErr}`);
        if (flowErr && !sawNew) break; if (!sawNew && i >= 24) break;
        if (sawNew && !bz) { if (++quiet >= 4) { ok = true; break; } } else quiet = 0;
      }
      if (!ok) {
        console.log(`  percobaan ${attempt} gagal (errorFlow=${flowErr})`);
        const d = await dump(`gen_${ci + 1}_${mode}_${attempt}`);
        if (isQuota(d) && modelFallback && mi < MODELS.length - 1) {          // kuota model ini habis: ganti model, ulang dari percobaan 1
          mi++; console.log(`  BERALIH MODEL ke ${MODELS[mi]} (kuota habis)`); attempt = 0; headlessFails = 0; continue;
        }
        if (mode === 'headless' && canFallback && ++headlessFails >= HEADLESS_TRIES) {
          if (fallbackUseful(d)) { await switchToHeaded(`${headlessFails} kegagalan headless`); attempt = 0; continue; }   // 3 percobaan baru dalam mode terlihat
          console.log('  tidak beralih: diagnosis menunjuk sebab yang tidak bergantung pada mode browser'); break;
        }
        await sleep(20000);
      }
    }
    console.log(ok ? `  permintaan ${ci + 1} selesai [${el()}]` : `  permintaan ${ci + 1} GAGAL setelah 3 percobaan`);
    if (!ok) break;
  }
}

// ---- DOWNLOAD: buka gambar teratas lalu telusuri dengan ArrowRight, kenali namanya, unduh yang cocok
async function download() {
  if (!missing().length) return; await reopen();
  const first = await page.evaluateHandle(`(${tilesSel.toString()})()[0]`); if (!first.asElement()) { console.log('tidak ada tile'); return; }
  await first.asElement().click(); await sleep(3500);
  const want = new Set(missing().map((x) => x.name)); const maxSteps = names.length * 2 + 300; let got = 0, stuck = 0, seen = 0, unknown = 0; const samples = [];
  for (let s = 0; s < maxSteps && want.size; s++) {
    const pos = await position(); const t = await assetName(); seen++;
    if (!t) { unknown++; if (samples.length < 5) samples.push(await title()); }
    const dest = path.join(outDir, t + '.jpg');
    if (t && want.has(t) && !fs.existsSync(dest)) {
      const td = Date.now();
      try {
        await page.locator('button').filter({ hasText: /^download$/ }).first().click(); await sleep(900);
        const [d] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), (res === '1k' ? page.getByText('Ukuran asli') : page.getByText('Resolusi ditingkatkan')).first().click()]);
        await d.saveAs(dest); want.delete(t); got++; console.log(`  OK ${t}.jpg (${((Date.now() - td) / 1000).toFixed(0)} dtk unduh ${res})`);
      } catch (e) { console.log('  GAGAL unduh', t, e.message.split('\n')[0]); await dump(`dl_${t}_${mode}`); await page.keyboard.press('Escape'); await sleep(800); }
    }
    if (!want.size) break;
    await page.keyboard.press('ArrowRight'); await sleep(1800);
    if ((await position()) === pos) { if (++stuck >= 3) { console.log('  navigasi berhenti (akhir daftar)'); break; } } else stuck = 0;
  }
  console.log(`unduh selesai: ${got} baru, ${seen} aset dilihat, ${unknown} tanpa nama [${el()}]`);
  if (want.size && unknown) console.log(`PERINGATAN NAMA_TIDAK_TERBACA: ${unknown} aset tidak punya kode [nama] maupun judul yang cocok (contoh judul: ${samples.filter(Boolean).join(' | ') || '-'}). ` +
    'Gambar kemungkinan SUDAH dibuat di Flow: jangan generate ulang, pakai --download-only. Bila semua aset tanpa nama, UI Flow berubah lagi: perbaiki assetName() di bulk.mjs.');
}

try {
  projectUrl = await openProject(); console.log(`proyek: ${projectUrl}`);
  if (!opt['download-only']) await generate();
  await download();
} finally { await ctx.close(); }
const left = missing();
console.log(`\nSELESAI ${items.length - left.length}/${items.length}` + (left.length ? ` | belum ada: ${left.map((x) => x.name).join(', ')}` : ''));
for (const x of items) if (!left.includes(x)) console.log('OUT: ' + path.join(outDir, x.name + '.jpg'));
process.exit(left.length ? 2 : 0);
