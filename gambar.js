// gambar.js - semua olah foto pakai sharp (library JS murni, pengganti olah.py + Pillow).
// PDF dari gambar dibikin pakai pdf-lib (embedJpg/embedPng + drawImage).
const fs = require('fs');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');

async function muatJpg(file, olah) {
  // olah: fungsi (sharpInstance) => sharpInstance, hasil akhir buffer JPEG
  let s = sharp(file);
  if (olah) s = olah(s);
  return s.jpeg({ quality: 85 }).toBuffer();
}

async function pdfDariJpgBuffers(buffers, keluar) {
  // tiap buffer JPEG = 1 halaman PDF seukuran gambarnya
  const doc = await PDFDocument.create();
  for (const buf of buffers) {
    const img = await doc.embedJpg(buf);
    const page = doc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  fs.writeFileSync(keluar, await doc.save());
  return keluar;
}

async function rapihinDasar(file, bw) {
  // rapihin ala scan: autocontrast (normalize) + tajam, bw = hitam putih
  let s = sharp(file);
  if (bw) s = s.grayscale();
  s = s.normalize().sharpen();
  return s.jpeg({ quality: 85 }).toBuffer();
}

async function fotoJadiPdf(fotoFiles, keluar, mode) {
  // tiap foto dirapihin dulu baru digabung jadi 1 pdf
  // mode: 'warna' (default) atau 'bw' (hitam putih)
  const buffers = [];
  for (const f of fotoFiles) buffers.push(await rapihinDasar(f, mode === 'bw'));
  return pdfDariJpgBuffers(buffers, keluar);
}

async function gambarJadiPdf(files, keluar) {
  // daftar gambar -> 1 PDF, 1 gambar = 1 halaman (tanpa dirapihin)
  const buffers = [];
  for (const f of files) buffers.push(await sharp(f).jpeg({ quality: 85 }).toBuffer());
  return pdfDariJpgBuffers(buffers, keluar);
}

async function kecilinFoto(masuk, keluar) {
  // kalo lebarnya gede, kecilin dulu (maks 1280), simpan JPEG quality 70
  let s = sharp(masuk);
  const meta = await s.metadata();
  if (meta.width && meta.width > 1280) s = s.resize(1280);
  await s.jpeg({ quality: 70 }).toFile(keluar);
  return keluar;
}

async function filterFoto(masuk, keluar, mode) {
  // filter ala camscanner: 'magic' (warna ditingkatin), 'gray', 'bw'
  let s = sharp(masuk);
  if (mode === 'magic') {
    s = s.normalize().modulate({ saturation: 1.4 }).sharpen();
  } else if (mode === 'gray') {
    s = s.grayscale().normalize();
  } else if (mode === 'bw') {
    s = s.grayscale().normalize().threshold(140).sharpen();
  } else {
    throw new Error('jenis filter ga dikenal, pake magic|gray|bw');
  }
  await s.jpeg({ quality: 85 }).toFile(keluar);
  return keluar;
}

async function bersihinFoto(masuk, keluar) {
  // bersihin dasar: kontras + agak terangin + tajem, tanpa ubah warna
  await sharp(masuk).normalize().modulate({ brightness: 1.1 }).sharpen().jpeg({ quality: 85 }).toFile(keluar);
  return keluar;
}

function tanggalWib() {
  // tanggal + jam WIB, format dd-mm-yyyy hh:mm
  const fmt = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const bagian = {};
  for (const p of fmt.formatToParts(new Date())) bagian[p.type] = p.value;
  return bagian.day + '-' + bagian.month + '-' + bagian.year + ' ' + bagian.hour + ':' + bagian.minute;
}

async function timestampFoto(masuk, keluar) {
  // tempel tanggal + jam WIB di pojok kanan bawah, kotak gelap + teks putih
  const teks = tanggalWib();
  const meta = await sharp(masuk).metadata();
  const lebar = meta.width || 800;
  const tinggi = meta.height || 600;
  const fontSize = Math.max(20, Math.round(lebar / 28));
  const padX = Math.round(fontSize * 0.6);
  const padY = Math.round(fontSize * 0.35);
  const kotakW = Math.round(teks.length * fontSize * 0.62 + padX * 2);
  const kotakH = Math.round(fontSize * 1.6 + padY * 2);
  const margin = Math.round(lebar * 0.015);
  const x0 = lebar - kotakW - margin;
  const y0 = tinggi - kotakH - margin;
  const svg = '<svg width="' + lebar + '" height="' + tinggi + '" xmlns="http://www.w3.org/2000/svg">'
    + '<rect x="' + x0 + '" y="' + y0 + '" width="' + kotakW + '" height="' + kotakH + '" fill="black" fill-opacity="0.55"/>'
    + '<text x="' + (x0 + padX) + '" y="' + (y0 + padY + fontSize) + '" font-family="sans-serif" font-size="' + fontSize + '" fill="white">' + teks + '</text>'
    + '</svg>';
  await sharp(masuk)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 85 })
    .toFile(keluar);
  return keluar;
}

async function ktpJadiPdf(depan, belakang, keluar) {
  // ktp depan + belakang jadi 1 pdf, 1 halaman (berdampingan, landscape)
  const tinggi = 1000;
  const pinggir = 40;
  const jarak = 40;
  async function siapin(f) {
    const buf = await sharp(f).normalize().resize({ height: tinggi }).jpeg({ quality: 85 }).toBuffer();
    const m = await sharp(buf).metadata();
    return { buf, width: m.width, height: m.height };
  }
  const a = await siapin(depan);
  const b = await siapin(belakang);
  const lebarHal = a.width + b.width + jarak + pinggir * 2;
  const tinggiHal = tinggi + pinggir * 2;
  const halaman = await sharp({
    create: { width: lebarHal, height: tinggiHal, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      { input: a.buf, top: pinggir, left: pinggir },
      { input: b.buf, top: pinggir, left: pinggir + a.width + jarak },
    ])
    .jpeg({ quality: 85 })
    .toBuffer();
  return pdfDariJpgBuffers([halaman], keluar);
}

async function bukuJadiPdf(masuk, keluar) {
  // satu foto halaman ganda dibelah vertikal: kiri 1 halaman, kanan 1 halaman
  const meta = await sharp(masuk).metadata();
  const lebar = meta.width || 0;
  const tinggi = meta.height || 0;
  const tengah = Math.floor(lebar / 2);
  const kiri = await sharp(masuk).extract({ left: 0, top: 0, width: tengah, height: tinggi }).normalize().jpeg({ quality: 85 }).toBuffer();
  const kanan = await sharp(masuk).extract({ left: tengah, top: 0, width: lebar - tengah, height: tinggi }).normalize().jpeg({ quality: 85 }).toBuffer();
  return pdfDariJpgBuffers([kiri, kanan], keluar);
}

module.exports = { fotoJadiPdf, gambarJadiPdf, kecilinFoto, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf, bukuJadiPdf, pdfDariJpgBuffers, tanggalWib };
