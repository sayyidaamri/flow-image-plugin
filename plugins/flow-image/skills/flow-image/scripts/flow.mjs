#!/usr/bin/env node
// flow-image: generate gambar (Nano Banana) lewat Google Flow dengan Playwright, dari folder mana pun.
//
//   node flow.mjs login                                  # sekali saja: login Google di jendela Chrome (bukan headless)
//   node flow.mjs gen --project "Nama Proyek" --out <folder> --prompt "..." [--name file] [--ratio 16:9] [--ref gambar.jpg]... [--res 2k|1k]
//   node flow.mjs gen --project "Nama Proyek" --out <folder> --jobs jobs.json|PROMPT_ASSET.md [--only B01,B02]
//   node flow.mjs bulk --project "Nama Proyek" --out <folder> --jobs bulk.json [--res 1k|2k] [--chunk 12]   # banyak gambar bernama sekaligus (lihat bulk.mjs / SKILL.md)
//   node flow.mjs projects                               # daftar proyek Flow yang dibuat/dipakai alat ini
//   opsi umum: --headed (langsung jendela terlihat), --no-fallback (tetap headless walau error), --project-url <url> (pakai proyek yang sudah ada)
//   mode: headless dulu; tiap kegagalan didiagnosis ke _diag_*.json (lihat diag.mjs), lalu beralih ke jendela terlihat bila diagnosis mendukung
//
// Data (profil login Google + daftar proyek) ada di %LOCALAPPDATA%\flow-image (bisa diganti env FLOW_IMAGE_HOME).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { attachDiag, fallbackUseful, MODELS, modelStart, isQuota } from './diag.mjs';

const DATA = process.env.FLOW_IMAGE_HOME || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'flow-image');
const PROFILE = path.join(DATA, 'profile'), REG = path.join(DATA, 'projects.json');
fs.mkdirSync(DATA, { recursive: true });

// ------------------------------------------------------------ argumen
const argv = process.argv.slice(2); const cmd = argv.shift();
if (cmd === 'bulk') { await import('./bulk.mjs'); }   // banyak gambar sekaligus (lihat bulk.mjs); bulk.mjs memanggil process.exit di akhir
const opt = { ref: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]; if (!a.startsWith('--')) continue;
  const k = a.slice(2), nx = argv[i + 1];
  if (nx === undefined || nx.startsWith('--')) opt[k] = true; else { i++; if (k === 'ref') opt.ref.push(nx); else opt[k] = nx; }
}
const die = (m) => { console.error('ERROR: ' + m); process.exit(1); };
const loadReg = () => { try { return JSON.parse(fs.readFileSync(REG, 'utf8')); } catch { return {}; } };
const saveReg = (r) => fs.writeFileSync(REG, JSON.stringify(r, null, 2));

async function launch(headed) {
  try {
    return await chromium.launchPersistentContext(PROFILE, {
      channel: 'chrome', headless: !headed, viewport: { width: 1400, height: 900 }, acceptDownloads: true,
      ignoreDefaultArgs: ['--enable-automation'], args: ['--disable-blink-features=AutomationControlled'],
    });
  } catch (e) { die('gagal membuka Chrome (profil sedang dipakai proses lain? tutup jendela Chrome flow-image). ' + e.message.split('\n')[0]); }
}

// ------------------------------------------------------------ login
if (cmd === 'login') {
  const ctx = await launch(true); const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto('https://flow.google.com/', { waitUntil: 'domcontentloaded' });
  console.log('Chrome terbuka. Login Google sampai halaman daftar proyek Flow terlihat, lalu TUTUP jendela. Sesi tersimpan di ' + PROFILE);
  await new Promise((r) => ctx.on('close', r)); console.log('Selesai.'); process.exit(0);
}
if (cmd === 'projects') {
  const r = loadReg(); const ks = Object.keys(r);
  console.log(ks.length ? ks.map((k) => `${k}  ${r[k].url}`).join('\n') : '(belum ada proyek tercatat)'); process.exit(0);
}
if (cmd === 'rename') {   // node flow.mjs rename --project-url <url> --project "Nama Baru"
  if (!opt['project-url'] || !opt.project) die('pakai: rename --project-url <url> --project "Nama Baru"');
  const ctx = await launch(!!opt.headed); const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(opt['project-url'], { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(7000);
  await page.mouse.click(120, 37); await page.waitForTimeout(800);
  await page.locator('input:visible').first().fill(opt.project); await page.keyboard.press('Enter'); await page.waitForTimeout(1800);
  let t = (await page.title()).replace(/^Google Flow\s*-\s*/, '').trim();
  if (t !== opt.project) { await page.locator('button').filter({ hasText: /^check$/ }).first().click().catch(() => {}); await page.waitForTimeout(1800); t = (await page.title()).replace(/^Google Flow\s*-\s*/, '').trim(); }
  const reg = loadReg(); reg[opt.project] = { url: page.url(), updated: new Date().toISOString() }; saveReg(reg);
  console.log(t === opt.project ? `OK nama proyek: "${t}"` : `GAGAL: judul sekarang "${t}"`); await ctx.close(); process.exit(t === opt.project ? 0 : 2);
}
if (cmd !== 'gen') die('perintah: login | gen | projects (lihat komentar di atas file)');

// ------------------------------------------------------------ job
function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'gambar'; }
function parseMd(md) {
  const locks = {};
  for (const m of md.matchAll(/^### (.+?)\n```\n([\s\S]*?)\n```/gm)) locks[m[1].trim()] = m[2].trim();
  const jobs = [];
  for (const m of md.matchAll(/^## (\w+?)_(\S+) — .*?· (\d+:\d+)\s*\n(?:Ref: (.*)\n)?```\n([\s\S]*?)\n```/gm)) {
    jobs.push({ code: m[1], name: `${m[1]}_${m[2]}`, ratio: m[3], refs: (m[4] || '').split(';').map((s) => s.trim()).filter(Boolean),
      prompt: m[5].replace(/\[([^\]]+)\]/g, (all, k) => locks[k.trim()] ?? all).replace(/\n/g, ' ') });
  }
  return jobs;
}
const outDir = path.resolve(opt.out || 'flow_out'); fs.mkdirSync(outDir, { recursive: true });
let jobs, jobsDir = process.cwd();
if (opt.jobs) {
  const jf = path.resolve(opt.jobs); jobsDir = path.dirname(jf); const txt = fs.readFileSync(jf, 'utf8');
  jobs = jf.endsWith('.json') ? JSON.parse(txt).map((j) => ({ ...j, refs: j.refs || [], ratio: j.ratio || '16:9', name: j.name || slug(j.prompt) })) : parseMd(txt);
  if (opt.only) { const set = String(opt.only).split(','); jobs = jobs.filter((j) => set.includes(j.code) || set.includes(j.name)); }
} else if (opt.prompt) {
  jobs = [{ name: opt.name || slug(opt.prompt), ratio: opt.ratio || '1:1', refs: opt.ref, prompt: opt.prompt }];
} else die('beri --prompt "..." atau --jobs <file>');
if (!jobs.length) die('tidak ada job yang cocok');
if (!opt.project && !opt['project-url']) die('wajib beri --project "Nama Proyek" (nama proyek Flow yang deskriptif, mis. "Video Brand Guidelines - aset")');
const projName = opt.project || null;
const res = String(opt.res || '2k').toLowerCase();
function resolveRef(r) {
  const tries = [path.resolve(r), path.resolve(jobsDir, r)]; let d = jobsDir;
  for (let i = 0; i < 4; i++) { d = path.dirname(d); tries.push(path.resolve(d, r)); }
  const hit = tries.find((p) => fs.existsSync(p)); if (!hit) throw new Error('referensi tidak ditemukan: ' + r); return hit;
}

// ------------------------------------------------------------ browser
// gen: headless dulu. Gagal -> diagnosis (_diag_*.json) -> beralih ke jendela terlihat bila masuk akal
let mode = opt.headed ? 'headed' : 'headless';
const canFallback = mode === 'headless' && !opt['no-fallback'];
let mi = modelStart(opt.model); const modelFallback = !opt['no-model-fallback'];   // kuota habis -> model berikutnya di MODELS
let ctx = await launch(mode === 'headed'); let page = ctx.pages()[0] ?? (await ctx.newPage()); let dump = attachDiag(page, outDir, mode);
console.log(`mode browser: ${mode}${canFallback ? ' (beralih ke terlihat bila gagal dan diagnosis mendukung)' : ''}`);
async function switchToHeaded(reason) {
  console.log(`\nBERALIH ke jendela Chrome terlihat (${reason}). Jangan klik jendelanya selama berjalan.`);
  await ctx.close().catch(() => {}); mode = 'headed';
  ctx = await launch(true); page = ctx.pages()[0] ?? (await ctx.newPage()); dump = attachDiag(page, outDir, mode);
}
const sleep = (ms) => page.waitForTimeout(ms);
const results = [];

async function needLogin() { return page.url().includes('accounts.google.com') || (await page.getByText(/Sign in|Masuk/i).first().isVisible().catch(() => false)) && !page.url().includes('/project/'); }
const title = async () => (await page.title()).replace(/^Google Flow\s*-\s*/, '').trim();

async function rename(name) {
  await page.mouse.click(120, 37); await sleep(800);
  const inp = page.locator('input:visible').first(); await inp.fill(name); await page.keyboard.press('Enter'); await sleep(1500);
  if ((await title()) !== name) { await page.locator('button').filter({ hasText: /^check$/ }).first().click().catch(() => {}); await sleep(1500); }
  console.log(`  proyek Flow diberi nama: "${await title()}"`);
}
async function createProject(name) {
  await page.goto('https://flow.google.com/', { waitUntil: 'domcontentloaded' }); await sleep(5000);
  if (await needLogin()) die('NEED_LOGIN: belum login. Jalankan: node flow.mjs login');
  await page.getByText('Project baru').first().click(); await page.waitForURL(/\/project\//, { timeout: 30000 }); await sleep(5000);
  await rename(name); return page.url();
}
async function openProject() {
  const reg = loadReg(); let url = opt['project-url'] || (projName && reg[projName]?.url);
  if (url) {
    await page.goto(url, { waitUntil: 'domcontentloaded' }); await sleep(6000);
    if (await needLogin()) die('NEED_LOGIN: belum login / sesi habis. Jalankan: node flow.mjs login');
    const ok = page.url().includes('/project/') && (await page.getByRole('textbox').count()) > 0;
    if (ok) { if (projName && (await title()) !== projName) await rename(projName); }
    else { console.log('  proyek lama tidak bisa dibuka, membuat yang baru'); url = null; }
  }
  if (!url) { if (!projName) die('proyek tidak bisa dibuka dan tidak ada --project untuk membuat baru'); url = await createProject(projName); }
  url = page.url().replace(/\/edit\/.*$/, ''); if (projName) { reg[projName] = { url, updated: new Date().toISOString() }; saveReg(reg); }
  return url;
}

const topTile = () => page.evaluate(() => { const t = [...document.querySelectorAll('img')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.x < 1030 && r.x > 230 && r.width > 150 && r.y > 60; })
  .sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y || a.getBoundingClientRect().x - b.getBoundingClientRect().x)[0]; return t ? t.src : ''; });
const busy = () => page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.children.length === 0 && /^\d{1,3}%$/.test((e.textContent || '').trim()) && e.offsetParent && e.getBoundingClientRect().x < 1030));
const attachedCount = () => page.evaluate(() => [...document.querySelectorAll('img')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.x > 1050 && r.y > 720 && r.width > 30; }).length);
// gambar hasil di balasan agen (panel kanan); thumbnail referensi di pesan/lampiran lebih kecil dari 100 px
const panelImgs = () => page.evaluate(() => [...document.querySelectorAll('img')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.x > 1040 && r.width > 100 && r.height > 50; }).map((e) => e.src));
// kegagalan dari sisi Flow: "Terjadi error. Coba lagi." (ada tombol Coba lagi) atau kartu "Gagal ... terhenti karena adanya gangguan sesi"
const errCount = async () => (await page.getByText('Terjadi error. Coba lagi.').count().catch(() => 0)) + (await page.getByText(/pembuatan gambar terhenti/).count().catch(() => 0)) + (await page.getByText(/kuota harian/).count().catch(() => 0));
const galleryUrl = (u) => u.replace(/\/edit\/.*$/, '').replace(/[?#].*$/, '');
// Flow kadang membuka ulang tampilan edit gambar terakhir; prompt lalu masuk ke kotak "Apa yang ingin Anda ubah?" (mengedit gambar lama)
async function ensureGallery(url) {
  for (let i = 0; i < 3; i++) {
    const inEdit = page.url().includes('/edit/') || (await page.getByPlaceholder('Apa yang ingin Anda ubah?').isVisible().catch(() => false));
    if (!inEdit) return;
    await page.keyboard.press('Escape').catch(() => {}); await sleep(1500);
    if (page.url().includes('/edit/')) { await page.goto(url, { waitUntil: 'domcontentloaded' }); await sleep(6000); }
  }
  if (page.url().includes('/edit/')) throw new Error('tidak bisa keluar dari tampilan edit gambar');
}

async function attach(abs) {
  const base = path.basename(abs, path.extname(abs));
  await page.locator('button').filter({ hasText: /^add$/ }).last().click(); await sleep(1200);
  const search = page.getByPlaceholder('Telusuri aset'); await search.fill(base.slice(0, 16)); await sleep(1200);
  const hit = () => page.locator(`:text("${base.slice(0, 14)}"):visible`).first();
  if (!(await hit().isVisible().catch(() => false))) {
    console.log('  upload referensi', path.basename(abs));
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.getByText('Upload media').click()]);
    await fc.setFiles(abs); await sleep(2500); await search.fill(base.slice(0, 16)); await sleep(1500);
  }
  await hit().click(); await sleep(600);
  await page.getByText('Tambahkan ke perintah').waitFor({ state: 'visible', timeout: 4000 }).then(() => page.getByText('Tambahkan ke perintah').click()).catch(() => {});
  await sleep(1500);
}

try {
  const projectUrl = galleryUrl(await openProject());
  for (let ji = 0; ji < jobs.length; ji++) {
    const job = jobs[ji];
    const t0 = Date.now(); console.log(`\n== ${job.name} (${MODELS[mi]}, ${job.ratio}${job.refs.length ? ', ' + job.refs.length + ' ref' : ''})`);
    try {
      await page.goto(projectUrl, { waitUntil: 'domcontentloaded' }); await sleep(6000);
      await ensureGallery(projectUrl);
      for (const r of job.refs) await attach(resolveRef(r));
      if (job.refs.length && (await attachedCount()) < job.refs.length) throw new Error('lampiran referensi tidak menempel');
      await ensureGallery(projectUrl);
      const before = new Set(await panelImgs()); const nBefore = before.size; let errs = await errCount(), retries = 0;
      const msg = `Buat 1 gambar, rasio ${job.ratio}, 1 output, model ${MODELS[mi]}.${job.refs.length ? ' Gunakan gambar referensi terlampir.' : ''} Prompt gambar: ${job.prompt}`;
      await page.getByRole('textbox').last().click(); await page.keyboard.insertText(msg); await sleep(500); await page.keyboard.press('Enter');
      // selesai = muncul gambar BARU di balasan agen (panel kanan), bukan perubahan tile galeri (urutan galeri tidak bisa dipercaya)
      let target = null, prev = '';
      for (let i = 0; i < 45 && !target; i++) {
        await sleep(8000);
        const e = await errCount();
        if (e > errs) {
          errs = e; await dump(`${job.name}_${mode}_${retries + 1}`);
          if (retries >= (mode === 'headless' && canFallback ? 1 : 2)) throw new Error('Flow gagal 3x ("Terjadi error" / "gangguan sesi"; kuota/beban, coba lagi nanti)');
          retries++; console.log(`  Flow error/gagal, ulang (${retries}/2)`);
          const btn = page.getByRole('button', { name: 'Coba lagi' }).last();
          if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
          else { await page.getByRole('textbox').last().click(); await page.keyboard.insertText('Coba buat lagi gambar yang sama persis seperti permintaan terakhir.'); await sleep(400); await page.keyboard.press('Enter'); }
          continue;
        }
        const now = await panelImgs(); const fresh = now.filter((s) => !before.has(s));
        if (now.length > nBefore && fresh.length) { const cur = fresh[fresh.length - 1]; if (cur === prev) target = cur; prev = cur; }
      }
      if (!target) throw new Error('timeout menunggu gambar (±6 menit)');
      await sleep(1500);
      const el = await page.evaluateHandle((src) => [...document.querySelectorAll('img')].filter((e) => e.src === src && e.getBoundingClientRect().x > 1040).pop(), target);
      await el.asElement().scrollIntoViewIfNeeded().catch(() => {}); await el.asElement().click();
      await page.waitForURL(/\/edit\//, { timeout: 15000 }).catch(() => {}); await sleep(3000);
      if (!page.url().includes('/edit/')) throw new Error('gambar hasil di panel tidak bisa dibuka (UI Flow berubah?)');
      await page.locator('button').filter({ hasText: /^download$/ }).first().click(); await sleep(1000);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), (res === '1k' ? page.getByText('Ukuran asli') : page.getByText('Resolusi ditingkatkan')).first().click()]);
      const out = path.join(outDir, `${job.name}.jpg`); await dl.saveAs(out); results.push(out);
      console.log(`  OK ${out} (${((Date.now() - t0) / 1000).toFixed(0)} dtk)`);
    } catch (e) {
      console.log('  GAGAL', job.name, '-', e.message.split('\n')[0]);
      const d = await dump(`${job.name}_${mode}_gagal`);
      if (isQuota(d) && modelFallback && mi < MODELS.length - 1) { mi++; console.log(`  BERALIH MODEL ke ${MODELS[mi]} (kuota habis)`); ji--; continue; }   // ulang job yang sama
      if (mode === 'headless' && canFallback) {
        if (fallbackUseful(d)) { await switchToHeaded('job gagal di headless'); ji--; continue; }   // ulang job yang sama
        console.log('  tidak beralih: diagnosis menunjuk sebab yang tidak bergantung pada mode browser');
      }
    }
  }
} finally { await ctx.close(); }
console.log(`\nSELESAI ${results.length}/${jobs.length}`); for (const r of results) console.log('OUT: ' + r);
process.exit(results.length === jobs.length ? 0 : 2);
