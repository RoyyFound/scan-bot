// scan.js - kerjaan beratnya di sini: baca teks, bikin pdf, baca qr, ngecilin file
// semua jalan lokal di hp, pake tool gratisan. ga ada yang manggil AI.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function jalanin(cmd, args, detik) {
  // bungkus execFile jadi promise biar gampang di-await
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: detik * 1000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').trim().slice(0, 200)));
      resolve(stdout);
    });
  });
}

async function bacaTeks(file) {
  // tesseract yang bacain, bahasa indo + inggris
  try {
    const out = await jalanin('tesseract', [file, 'stdout', '-l', 'ind+eng'], 60);
    return out.trim();
  } catch (e) {
    // kalo data bahasa indonya ga ada, coba inggris aja
    if (/traineddata|data file/i.test(e.message)) {
      const out = await jalanin('tesseract', [file, 'stdout', '-l', 'eng'], 60);
      return out.trim();
    }
    throw e;
  }
}

async function fotoJadiPdf(fotoFiles, keluar, mode) {
  // tiap foto dirapihin dulu (olah.py) baru digabung jadi 1 pdf
  // mode: 'warna' (default, warna asli dipertahanin) atau 'bw' (hitam putih)
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'scan', mode || 'warna', keluar, ...fotoFiles], 120);
  return keluar;
}

async function bacaKode(file) {
  // zbarimg yang nyari qr/barcode di foto
  const out = await jalanin('zbarimg', ['--quiet', '--raw', file], 30);
  return out.split('\n').map((s) => s.trim()).filter(Boolean);
}

async function kecilinFoto(masuk, keluar) {
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'kecil', masuk, keluar], 60);
  return keluar;
}

async function kecilinPdf(masuk, keluar) {
  // ghostscript, setting ebook (150dpi) - cukup buat dibaca, ukuran jauh turun
  await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/ebook', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-sOutputFile=' + keluar, masuk], 90);
  return keluar;
}

function ukuran(file) {
  try { return fs.statSync(file).size; } catch (_) { return 0; }
}

function bagusinUkuran(byte) {
  if (byte >= 1024 * 1024) return (byte / 1024 / 1024).toFixed(1) + ' MB';
  if (byte >= 1024) return Math.round(byte / 1024) + ' KB';
  return byte + ' B';
}

module.exports = { bacaTeks, fotoJadiPdf, bacaKode, kecilinFoto, kecilinPdf, ukuran, bagusinUkuran };
