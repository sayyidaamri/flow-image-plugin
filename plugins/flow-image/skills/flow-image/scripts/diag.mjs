// flow-image DIAG: rekam penyebab error Flow supaya tidak menebak.
// attachDiag(page, outDir, mode) memasang pendengar (request gagal / HTTP >= 400, console error, pageerror) dalam ring buffer,
// lalu mengembalikan dump(label) yang menulis <outDir>/_diag_<label>.json + .png dan mencetak ringkasan penyebab.
// Tidak merekam cookie, header, atau isi request; isi respons error dipotong 400 karakter dan alamat email disamarkan.
import fs from 'node:fs';
import path from 'node:path';

const redact = (s) => String(s || '').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>').replace(/\s+/g, ' ');
const short = (u) => { try { const x = new URL(u); return x.host + x.pathname.slice(0, 90); } catch { return String(u).slice(0, 100); } };
const STATIC = /\.(png|jpe?g|webp|gif|svg|woff2?|ttf|css)(\?|$)/i;

export function attachDiag(page, outDir, mode) {
  const ev = [];
  const push = (o) => { ev.push({ t: new Date().toISOString().slice(11, 23), ...o }); if (ev.length > 100) ev.shift(); };
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') push({ k: 'console.' + m.type(), msg: redact(m.text()).slice(0, 300) }); });
  page.on('pageerror', (e) => push({ k: 'pageerror', msg: redact(e.message).slice(0, 300) }));
  page.on('requestfailed', (r) => { if (!STATIC.test(r.url())) push({ k: 'requestfailed', method: r.method(), url: short(r.url()), err: r.failure()?.errorText || '' }); });
  page.on('response', async (r) => {
    const s = r.status(); if (s < 400 || STATIC.test(r.url())) return;
    const rt = r.request().resourceType(); let body = '';
    if (rt === 'xhr' || rt === 'fetch') body = redact(await r.text().catch(() => '')).slice(0, 400);
    push({ k: 'http', status: s, method: r.request().method(), url: short(r.url()), body });
  });

  // teks di sekitar pesan error di UI Flow (balasan agen sering lebih spesifik dari "Terjadi error")
  const uiText = () => page.evaluate(() => {
    const t = document.body.innerText; const i = t.search(/Terjadi error|Batas maksimum|terhenti|tidak dapat|can't|cannot|kebijakan|policy/i);
    return i < 0 ? t.slice(-500) : t.slice(Math.max(0, i - 400), i + 200);
  }).catch(() => '');

  return async function dump(label) {
    const env = await page.evaluate(() => ({ ua: navigator.userAgent, webdriver: navigator.webdriver, lang: navigator.language, url: location.href.replace(/[?#].*$/, '') })).catch(() => ({}));
    const ui = redact(await uiText());
    const net = ev.filter((e) => e.k === 'http' || e.k === 'requestfailed');
    const blob = (JSON.stringify(ev) + ' ' + ui).toLowerCase();
    const hints = [], has = (re) => re.test(blob), st = (f) => net.some((e) => e.status && f(e.status));
    // urutan: sebab yang TIDAK bisa diperbaiki dengan beralih ke jendela terlihat lebih dulu
    if (has(/batas maksimum pembuatan/)) hints.push('LIMIT: lebih dari 24 aset per permintaan, turunkan --chunk');
    if (st((s) => s === 429) || has(/resource_exhausted|quota|kuota|rate limit/)) hints.push('KUOTA: rate limit/kuota (429/RESOURCE_EXHAUSTED), tunggu beberapa menit');
    if (st((s) => s === 401) || has(/unauthenticated|accounts\.google\.com/)) hints.push('LOGIN: sesi habis (401), jalankan node flow.mjs login');
    if (has(/safety|responsible ai|kebijakan|policy|melanggar|tidak dapat membuat gambar/)) hints.push('PROMPT: kemungkinan ditolak filter keamanan/kebijakan, ubah prompt');
    if (st((s) => s === 403) || has(/permission_denied|recaptcha|unusual traffic|automated/)) hints.push('DITOLAK: server menolak (403/PERMISSION_DENIED/reCAPTCHA), kemungkinan deteksi otomatisasi');
    if (st((s) => s >= 500)) hints.push('SERVER: error 5xx di sisi Google, biasanya sementara');
    if (net.some((e) => e.k === 'requestfailed' && /streamCreationAgentChat/.test(e.url)) && !st(() => true))
      hints.push('STREAM: koneksi chat agen Flow (streamCreationAgentChat) diputus tanpa kode HTTP; pola yang teramati saat headless (Nov 2026)');
    if (/headlesschrome/i.test(env.ua || '')) hints.push('HEADLESS: user agent berisi "HeadlessChrome" (Flow diketahui menolak headless sejak Nov 2026)');
    else if (mode === 'headless') hints.push('HEADLESS: berjalan tanpa jendela');
    if (env.webdriver) hints.push('navigator.webdriver = true');
    if (!net.length) hints.push('tidak ada request gagal yang terekam (error hanya terlihat di UI)');

    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `_diag_${label}.json`);
    fs.writeFileSync(file, JSON.stringify({ label, mode, when: new Date().toISOString(), env, ui, hints, events: ev }, null, 2));
    await page.screenshot({ path: file.replace(/\.json$/, '.png') }).catch(() => {});
    console.log(`  DIAG ${label} [${mode}]: ${hints.join(' | ')}`);
    for (const e of net.slice(-5)) console.log(`    ${e.status || e.err} ${e.method || ''} ${e.url}${e.body ? ' | ' + e.body.slice(0, 160) : ''}`);
    if (ui) console.log(`    UI: ${ui.slice(-200)}`);
    console.log(`    file: ${file}`);
    return { hints, net };
  };
}

// Model gambar di Flow (urutan turun saat kuota habis). Dicek di Setelan agen > Default gambar, Des 2026.
export const MODELS = ['Nano Banana 3', 'Nano Banana 2.1', 'Nano Banana 2 Lite'];
export function modelStart(name) {
  if (!name || name === true) return 0;
  const i = MODELS.findIndex((m) => m.toLowerCase().replace(/\s+/g, '') === String(name).toLowerCase().replace(/\s+/g, ''));
  if (i < 0) { console.error(`ERROR: --model tidak dikenal. Pilihan: ${MODELS.join(', ')}`); process.exit(1); }
  return i;
}
export const isQuota = (d) => !!d && d.hints.some((h) => /^KUOTA:/.test(h));

// Apakah beralih ke jendela terlihat masuk akal untuk hasil diagnosis ini?
export const fallbackUseful = (d) => !d || !d.hints.some((h) => /^(LIMIT|KUOTA|LOGIN|PROMPT):/.test(h));
