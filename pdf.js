// pdf.js - semua olah PDF pakai pdf-lib + pdfjs-dist (library JS murni,
// pengganti ghostscript). Render halaman pakai pdfjs-dist + @napi-rs/canvas.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');

let _pdfjs = null;
async function loadPdfjs() {
  if (!_pdfjs) _pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return _pdfjs;
}

function canvasFactory() {
  // pdfjs butuh factory canvas; @napi-rs/canvas (prebuilt, tanpa tool sistem)
  const { createCanvas } = require('@napi-rs/canvas');
  return {
    create(w, h) { const c = createCanvas(w, h); return { canvas: c, context: c.getContext('2d') }; },
    reset(cv, w, h) { cv.canvas.width = w; cv.canvas.height = h; },
    destroy(cv) { cv.canvas.width = 0; cv.canvas.height = 0; },
  };
}

async function muatPdf(masuk) {
  return PDFDocument.load(fs.readFileSync(masuk), { ignoreEncryption: true });
}

async function simpanPdf(doc, keluar) {
  fs.writeFileSync(keluar, await doc.save());
  return keluar;
}

async function hitungHalaman(masuk) {
  const doc = await muatPdf(masuk);
  return doc.getPageCount();
}

async function gabungPdf(files, keluar) {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const src = await muatPdf(f);
    const halaman = await doc.copyPages(src, src.getPageIndices());
    for (const h of halaman) doc.addPage(h);
  }
  return simpanPdf(doc, keluar);
}

async function pisahPdf(masuk, keluarDir) {
  // tiap halaman jadi file pdf sendiri (hal-1.pdf, hal-2.pdf, ...)
  fs.mkdirSync(keluarDir, { recursive: true });
  const src = await muatPdf(masuk);
  const n = src.getPageCount();
  const hasil = [];
  for (let i = 0; i < n; i++) {
    const doc = await PDFDocument.create();
    const [h] = await doc.copyPages(src, [i]);
    doc.addPage(h);
    const keluar = path.join(keluarDir, 'hal-' + (i + 1) + '.pdf');
    await simpanPdf(doc, keluar);
    hasil.push(keluar);
  }
  return hasil;
}

async function putarPdf(masuk, keluar) {
  // tiap halaman diputar 90 derajat searah jarum jam (rotasi metadata, tanpa render)
  const doc = await muatPdf(masuk);
  for (const page of doc.getPages()) {
    page.setRotation(degrees((page.getRotation().angle + 90) % 360));
  }
  return simpanPdf(doc, keluar);
}

async function hapusHalamanPdf(masuk, keluar, nomor) {
  // hapus halaman ke-nomor (1-based)
  const doc = await muatPdf(masuk);
  const n = doc.getPageCount();
  if (nomor < 1 || nomor > n) throw new Error('nomor halaman di luar jangkauan (1-' + n + ')');
  if (n === 1) throw new Error('pdf cuma 1 halaman, ga bisa dihapus');
  doc.removePage(nomor - 1);
  return simpanPdf(doc, keluar);
}

async function watermarkPdf(masuk, keluar, teks) {
  // watermark teks diagonal abu-abu transparan di tiap halaman (native pdf-lib, tanpa render)
  const doc = await muatPdf(masuk);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(28, Math.min(72, Math.floor(width / 10)));
    const tw = font.widthOfTextAtSize(teks, size);
    page.drawText(teks, {
      x: (width - tw) / 2, y: height / 2, size, font,
      color: rgb(0.5, 0.5, 0.5), opacity: 0.25, rotate: degrees(30),
    });
  }
  return simpanPdf(doc, keluar);
}

async function tandaTanganPdf(masuk, sig, keluar) {
  // tanda tangan ditempel di halaman terakhir, pojok kanan bawah.
  // putih jadi transparan (piksel r,g,b > 240 -> alpha 0), via sharp raw pixel.
  const doc = await muatPdf(masuk);
  const halaman = doc.getPages();
  const terakhir = halaman[halaman.length - 1];
  const { width: pw, height: ph } = terakhir.getSize();
  const lebarTtd = Math.round(pw * 0.25);
  const { data, info } = await sharp(sig).resize({ width: lebarTtd }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) data[i + 3] = 0;
  }
  const pngBuf = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  const img = await doc.embedPng(pngBuf);
  const margin = pw * 0.03;
  const th = img.height * (lebarTtd / img.width);
  terakhir.drawImage(img, { x: pw - lebarTtd - margin, y: margin, width: lebarTtd, height: th });
  return simpanPdf(doc, keluar);
}

async function renderHalaman(masuk, scale) {
  // render semua halaman jadi buffer PNG (pdfjs-dist + canvas)
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(fs.readFileSync(masuk));
  const pdf = await pdfjs.getDocument({ data, canvasFactory: canvasFactory() }).promise;
  const { createCanvas } = require('@napi-rs/canvas');
  const hasil = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: scale || 1.5 });
    const canvas = createCanvas(Math.floor(vp.width), Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    hasil.push(canvas.toBuffer('image/png'));
  }
  return hasil;
}

async function pdfJadiGambar(masuk, keluarDir, dpi) {
  // tiap halaman pdf jadi png (hal-1.png, hal-2.png, ...)
  fs.mkdirSync(keluarDir, { recursive: true });
  const scale = (dpi || 150) / 72;
  const buffers = await renderHalaman(masuk, scale);
  const hasil = [];
  for (let i = 0; i < buffers.length; i++) {
    const keluar = path.join(keluarDir, 'hal-' + (i + 1) + '.png');
    fs.writeFileSync(keluar, buffers[i]);
    hasil.push(keluar);
  }
  return hasil;
}

async function ambilTeksEmbedded(masuk) {
  // teks embedded per halaman via pdfjs-dist getTextContent
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(fs.readFileSync(masuk));
  const pdf = await pdfjs.getDocument({ data }).promise;
  const potongan = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const teks = tc.items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
    potongan.push('\n\n--- Halaman ' + i + ' ---\n\n' + teks);
  }
  return potongan.join('').replace(/^\n\n/, '');
}

async function pdfJadiTeks(masuk, tmpDir) {
  // 1) coba teks embedded; 2) kalau kosong (PDF hasil scan), render + OCR per halaman
  const embedded = await ambilTeksEmbedded(masuk);
  if (embedded.replace(/--- Halaman \d+ ---/g, '').trim()) return embedded;
  fs.mkdirSync(tmpDir, { recursive: true });
  const { bacaTeks } = require('./ocr');
  const gambar = await pdfJadiGambar(masuk, tmpDir, 200);
  const potongan = [];
  for (let i = 0; i < gambar.length; i++) {
    const teks = await bacaTeks(gambar[i]);
    potongan.push('\n\n--- Halaman ' + (i + 1) + ' ---\n\n' + teks);
  }
  return potongan.join('').replace(/^\n\n/, '');
}

async function kecilinPdf(masuk, keluar) {
  // render tiap halaman -> JPEG quality 70 -> rebuild pdf-lib.
  // Skala render adaptif: lebar hasil maks ~1650px (halaman foto besar
  // jangan malah diperbesar 1.5x - itu yang bikin hasil lebih gede).
  // Kalau hasil tetap lebih besar dari aslinya, pakai file asli apa adanya.
  try {
    const pdfjs = await loadPdfjs();
    const { createCanvas } = require('@napi-rs/canvas');
    const data = new Uint8Array(fs.readFileSync(masuk));
    const pdf = await pdfjs.getDocument({ data, canvasFactory: canvasFactory() }).promise;
    const doc = await PDFDocument.create();
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const vp0 = page.getViewport({ scale: 1 });
      const scale = Math.min(2.0, 1650 / vp0.width);
      const vp = page.getViewport({ scale });
      const canvas = createCanvas(Math.floor(vp.width), Math.floor(vp.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      const jpg = await sharp(canvas.toBuffer('image/png')).jpeg({ quality: 70 }).toBuffer();
      const img = await doc.embedJpg(jpg);
      const p = doc.addPage([img.width, img.height]);
      p.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
    const baru = await doc.save();
    if (baru.length >= fs.statSync(masuk).size) {
      fs.copyFileSync(masuk, keluar);
      return keluar;
    }
    fs.writeFileSync(keluar, baru);
    return keluar;
  } catch (e) {
    console.log('kecilinPdf: render gagal (' + (e.message || e).slice(0, 80) + '), fallback file asli');
    fs.copyFileSync(masuk, keluar);
    return keluar;
  }
}

module.exports = { hitungHalaman, gabungPdf, pisahPdf, putarPdf, hapusHalamanPdf, watermarkPdf, tandaTanganPdf, renderHalaman, pdfJadiGambar, ambilTeksEmbedded, pdfJadiTeks, kecilinPdf };
